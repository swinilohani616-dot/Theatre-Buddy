import type pg from 'pg';

/** PostgreSQL rejects NOTIFY payloads of 8,000 bytes or more; keep a margin. */
export const NOTIFY_PAYLOAD_LIMIT = 7_900;
const BATCH = 500;

/** Fields kept when a payload is too large to send whole; clients then refetch over HTTP. */
const IDENTIFYING_FIELDS = ['showId', 'version', 'holdId', 'bookingId'];

export interface RelayResult {
  published: number;
  truncated: number;
}

/** The message sent on the realtime channel for one outbox event. */
export function liveMessageFor(eventType: string, payload: Record<string, unknown>): string {
  const full = JSON.stringify({ ...payload, type: eventType });
  if (Buffer.byteLength(full) <= NOTIFY_PAYLOAD_LIMIT) return full;
  const minimal: Record<string, unknown> = { type: eventType, truncated: true };
  for (const field of IDENTIFYING_FIELDS) {
    if (payload[field] !== undefined) minimal[field] = payload[field];
  }
  return JSON.stringify(minimal);
}

/**
 * Publishes committed outbox events (docs/07 §9) to `pg_notify(channel, message)`, oldest
 * first, and marks them published in the same transaction. NOTIFY is transactional, so an
 * event is either both sent and marked, or neither: delivery is at-least-once, never lost.
 * Rows are claimed with SKIP LOCKED, so even two relays could not publish one row twice.
 */
export async function relayOutboxBatch(pool: pg.Pool, channel: string): Promise<RelayResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{
      id: string;
      event_type: string;
      payload: Record<string, unknown>;
    }>(
      `SELECT id, event_type, payload FROM outbox_events
       WHERE published_at IS NULL
       ORDER BY id
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [BATCH],
    );
    let truncated = 0;
    const messages = rows.map((row) => {
      const message = liveMessageFor(row.event_type, row.payload);
      if (message.includes('"truncated":true')) truncated += 1;
      return message;
    });
    if (messages.length > 0) {
      // unnest yields rows in array order, so notifications keep the outbox order.
      await client.query(`SELECT pg_notify($1, m) FROM unnest($2::text[]) AS m`, [
        channel,
        messages,
      ]);
      await client.query(
        `UPDATE outbox_events SET published_at = now(), attempts = attempts + 1
         WHERE id = ANY($1::bigint[])`,
        [rows.map((r) => r.id)],
      );
    }
    await client.query('COMMIT');
    return { published: rows.length, truncated };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Drains every pending event, batch by batch. */
export async function relayOutbox(pool: pg.Pool, channel: string): Promise<RelayResult> {
  const total: RelayResult = { published: 0, truncated: 0 };
  for (;;) {
    const batch = await relayOutboxBatch(pool, channel);
    total.published += batch.published;
    total.truncated += batch.truncated;
    if (batch.published < BATCH) return total;
  }
}

/** Retention (docs/07 §9): published events older than `days` are deleted in batches. */
export async function purgePublishedOutbox(pool: pg.Pool, days = 7): Promise<number> {
  let deleted = 0;
  for (;;) {
    const result = await pool.query(
      `DELETE FROM outbox_events WHERE id IN (
         SELECT id FROM outbox_events
         WHERE published_at IS NOT NULL AND published_at < now() - make_interval(days => $1)
         LIMIT 5000)`,
      [days],
    );
    deleted += result.rowCount ?? 0;
    if ((result.rowCount ?? 0) < 5000) return deleted;
  }
}
