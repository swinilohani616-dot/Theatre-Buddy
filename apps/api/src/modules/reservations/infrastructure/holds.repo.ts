import {
  HOLD_ABSOLUTE_CAP_SECONDS,
  HOLD_EXTENSION_SECONDS,
  HOLD_MAX_EXTENSIONS,
  type Hold,
  type HoldStatus,
  type SeatStateCode,
} from '@theatre-buddy/contracts';
import type { LockedSeat } from '../domain/hold-policy.js';
import { isoSql, type TxClient } from './transaction.js';

/**
 * SQL for the reservation engine (docs/07). Every function runs on a client inside a
 * transaction opened by `inReservationTransaction`. Lock order everywhere:
 *   1. the caller's own `seat_holds` row,
 *   2. `show_seats` rows in ascending seat_id order,
 *   3. other holds only with SKIP LOCKED (never waited on),
 *   4. the `shows` row, last, for the version bump.
 */

export interface ShowForSale {
  status: string;
  onSale: boolean;
  ttlSeconds: number;
}

/** The show as customers see it; undefined when it is not publicly visible. */
export async function findShowForSale(
  client: TxClient,
  showId: string,
): Promise<ShowForSale | undefined> {
  const { rows } = await client.query<{ status: string; on_sale: boolean; ttl: number }>(
    `SELECT s.status::text AS status, (s.status = 'ON_SALE' AND s.starts_at > now()) AS on_sale,
            coalesce(s.hold_ttl_seconds, v.hold_ttl_seconds) AS ttl
     FROM shows s
     JOIN halls h ON h.id = s.hall_id
     JOIN venues v ON v.id = h.venue_id
     JOIN events e ON e.id = s.event_id
     WHERE s.id = $1 AND s.status <> 'SCHEDULED' AND s.layout_id IS NOT NULL
       AND v.status = 'ACTIVE' AND e.status = 'PUBLISHED'`,
    [showId],
  );
  const row = rows[0];
  return row && { status: row.status, onSale: row.on_sale, ttlSeconds: row.ttl };
}

export interface LockedHold {
  id: string;
  showId: string;
  userId: string | null;
  status: HoldStatus;
  /** `expires_at > now()`. */
  live: boolean;
  seatCount: number;
}

const HOLD_COLUMNS = `id, show_id, user_id, status::text AS status, expires_at > now() AS live, seat_count`;

type HoldRow = {
  id: string;
  show_id: string;
  user_id: string | null;
  status: HoldStatus;
  live: boolean;
  seat_count: number;
};

const toLockedHold = (row: HoldRow): LockedHold => ({
  id: row.id,
  showId: row.show_id,
  userId: row.user_id,
  status: row.status,
  live: row.live,
  seatCount: row.seat_count,
});

/** Locks one hold row (step 1 of the lock order). */
export async function lockHold(client: TxClient, holdId: string): Promise<LockedHold | undefined> {
  const { rows } = await client.query<HoldRow>(
    `SELECT ${HOLD_COLUMNS} FROM seat_holds WHERE id = $1 FOR UPDATE`,
    [holdId],
  );
  return rows[0] && toLockedHold(rows[0]);
}

/** Locks the owner's ACTIVE or CHECKOUT hold on a show, if any (step 1 of the lock order). */
export async function lockOwnersLiveHold(
  client: TxClient,
  showId: string,
  ownerKey: string,
): Promise<LockedHold | undefined> {
  const { rows } = await client.query<HoldRow>(
    `SELECT ${HOLD_COLUMNS} FROM seat_holds
     WHERE show_id = $1 AND owner_key = $2 AND status IN ('ACTIVE', 'CHECKOUT')
     FOR UPDATE`,
    [showId, ownerKey],
  );
  return rows[0] && toLockedHold(rows[0]);
}

/** Ends a hold the caller has locked. */
export async function endHold(
  client: TxClient,
  holdId: string,
  status: 'RELEASED' | 'EXPIRED',
  reason: 'USER' | 'EXPIRED' | 'REPLACED' | 'PAYMENT_FAILED' | 'SHOW_CANCELLED',
): Promise<void> {
  await client.query(
    `UPDATE seat_holds SET status = $2, released_at = now(), release_reason = $3 WHERE id = $1`,
    [holdId, status, reason],
  );
}

/**
 * Locks show seats in ascending seat_id order (step 2): the requested seats plus, when
 * replacing, every seat the hold currently owns. Overlapping requests queue on the first
 * shared seat instead of deadlocking.
 */
export async function lockSeats(
  client: TxClient,
  showId: string,
  seatIds: readonly string[],
  alsoHeldBy?: string,
): Promise<LockedSeat[]> {
  const { rows } = await client.query<{
    seat_id: string;
    status: LockedSeat['status'];
    hold_id: string | null;
    available: boolean;
  }>(
    `SELECT seat_id, status::text AS status, hold_id,
            (status = 'AVAILABLE' OR (status = 'HELD' AND held_until <= now())) AS available
     FROM show_seats
     WHERE show_id = $1 AND (seat_id = ANY($2::uuid[]) OR ($3::uuid IS NOT NULL AND hold_id = $3))
     ORDER BY seat_id
     FOR UPDATE`,
    [showId, seatIds, alsoHeldBy ?? null],
  );
  return rows.map((row) => ({
    seatId: row.seat_id,
    status: row.status,
    holdId: row.hold_id,
    available: row.available,
  }));
}

/**
 * Marks holds whose expired seats were just taken over as EXPIRED (docs/07 §5 step 4).
 * SKIP LOCKED: if the sweeper or the owner has the row, it is left ACTIVE-but-lapsed, which
 * every reader already treats as expired, and the sweeper finishes the job.
 */
export async function expireTakenOverHolds(
  client: TxClient,
  holdIds: readonly string[],
): Promise<{ holdId: string; showId: string; seatIds: string[] }[]> {
  if (holdIds.length === 0) return [];
  const { rows } = await client.query<{ id: string; show_id: string; seat_ids: string[] }>(
    `WITH victims AS (
       SELECT id FROM seat_holds
       WHERE id = ANY($1::uuid[]) AND status = 'ACTIVE' AND expires_at <= now()
       ORDER BY id
       FOR UPDATE SKIP LOCKED
     )
     UPDATE seat_holds h
     SET status = 'EXPIRED', released_at = now(), release_reason = 'EXPIRED'
     FROM victims v WHERE h.id = v.id
     RETURNING h.id, h.show_id,
       ARRAY(SELECT i.seat_id::text FROM seat_hold_items i
             WHERE i.hold_id = h.id AND i.removed_at IS NULL ORDER BY i.seat_id) AS seat_ids`,
    [holdIds],
  );
  return rows.map((r) => ({ holdId: r.id, showId: r.show_id, seatIds: r.seat_ids }));
}

/** Inserts a new ACTIVE hold; the TTL starts now (database clock). */
export async function insertHold(
  client: TxClient,
  input: {
    showId: string;
    userId: string;
    seatCount: number;
    ttlSeconds: number;
    idempotencyKey: string;
  },
): Promise<{ id: string }> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO seat_holds (show_id, user_id, status, seat_count, expires_at, idempotency_key)
     VALUES ($1, $2, 'ACTIVE', $3, now() + make_interval(secs => $4), $5)
     RETURNING id`,
    [input.showId, input.userId, input.seatCount, input.ttlSeconds, input.idempotencyKey],
  );
  return rows[0]!;
}

/** Records seats as part of a hold (re-adding a previously removed seat clears `removed_at`). */
export async function addHoldItems(
  client: TxClient,
  holdId: string,
  showId: string,
  seatIds: readonly string[],
): Promise<void> {
  if (seatIds.length === 0) return;
  await client.query(
    `INSERT INTO seat_hold_items (hold_id, show_id, seat_id)
     SELECT $1, $2, unnest($3::uuid[])
     ON CONFLICT (hold_id, seat_id) DO UPDATE SET removed_at = NULL, added_at = now()`,
    [holdId, showId, seatIds],
  );
}

export async function removeHoldItems(
  client: TxClient,
  holdId: string,
  seatIds: readonly string[],
): Promise<void> {
  if (seatIds.length === 0) return;
  await client.query(
    `UPDATE seat_hold_items SET removed_at = now()
     WHERE hold_id = $1 AND seat_id = ANY($2::uuid[]) AND removed_at IS NULL`,
    [holdId, seatIds],
  );
}

/**
 * Takes seats for a hold. The WHERE clause repeats the availability predicate (belt and
 * braces); the caller asserts every seat was taken. `held_until` mirrors the hold's expiry.
 */
export async function takeSeats(
  client: TxClient,
  showId: string,
  holdId: string,
  seatIds: readonly string[],
): Promise<number> {
  if (seatIds.length === 0) return 0;
  const result = await client.query(
    `UPDATE show_seats ss
     SET status = 'HELD', hold_id = h.id, held_until = h.expires_at, updated_at = now()
     FROM seat_holds h
     WHERE h.id = $2 AND ss.show_id = $1 AND ss.seat_id = ANY($3::uuid[])
       AND (ss.status = 'AVAILABLE' OR (ss.status = 'HELD' AND ss.held_until <= now()))`,
    [showId, holdId, seatIds],
  );
  return result.rowCount ?? 0;
}

/** Gives seats held by `holdId` back. Only rows still HELD by that hold are touched. */
export async function releaseSeats(
  client: TxClient,
  showId: string,
  holdId: string,
  seatIds?: readonly string[],
): Promise<string[]> {
  const { rows } = await client.query<{ seat_id: string }>(
    `UPDATE show_seats
     SET status = 'AVAILABLE', hold_id = NULL, held_until = NULL, updated_at = now()
     WHERE show_id = $1 AND hold_id = $2 AND status = 'HELD'
       AND ($3::uuid[] IS NULL OR seat_id = ANY($3::uuid[]))
     RETURNING seat_id`,
    [showId, holdId, seatIds ?? null],
  );
  return rows.map((r) => r.seat_id).sort();
}

export async function setHoldSeatCount(
  client: TxClient,
  holdId: string,
  seatCount: number,
): Promise<void> {
  await client.query(`UPDATE seat_holds SET seat_count = $2 WHERE id = $1`, [holdId, seatCount]);
}

/**
 * The one-time extension (docs/07 §2): +2 minutes, never beyond 20 minutes after the hold
 * was created. Returns false when no extension is possible. The caller holds the hold lock
 * and the seat locks, so the seats' `held_until` moves together with `expires_at`.
 */
export async function extendHold(client: TxClient, holdId: string): Promise<boolean> {
  const result = await client.query(
    `WITH extended AS (
       UPDATE seat_holds
       SET expires_at = least(expires_at + make_interval(secs => $2),
                              created_at + make_interval(secs => $3)),
           extensions_used = extensions_used + 1
       WHERE id = $1 AND status = 'ACTIVE' AND expires_at > now() AND extensions_used < $4
         AND least(expires_at + make_interval(secs => $2),
                   created_at + make_interval(secs => $3)) > expires_at
       RETURNING id, show_id, expires_at
     )
     UPDATE show_seats ss SET held_until = e.expires_at, updated_at = now()
     FROM extended e
     WHERE ss.show_id = e.show_id AND ss.hold_id = e.id AND ss.status = 'HELD'
     RETURNING ss.seat_id`,
    [holdId, HOLD_EXTENSION_SECONDS, HOLD_ABSOLUTE_CAP_SECONDS, HOLD_MAX_EXTENSIONS],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * Bumps the show's availability version and writes the matching outbox event in one
 * statement, as the transaction's last step, so the show row is locked for microseconds
 * (docs/07 §4). Returns the new version.
 */
export async function publishSeatChanges(
  client: TxClient,
  showId: string,
  changes: [string, SeatStateCode][],
): Promise<number> {
  const { rows } = await client.query<{ version: string }>(
    `WITH bumped AS (
       UPDATE shows SET availability_version = availability_version + 1
       WHERE id = $1 RETURNING availability_version
     )
     INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload)
     SELECT 'show', $1, 'seats.changed',
            jsonb_build_object('showId', $1::text, 'version', b.availability_version,
                               'changes', $2::jsonb)
     FROM bumped b
     RETURNING payload->>'version' AS version`,
    [showId, JSON.stringify(changes)],
  );
  return Number(rows[0]!.version);
}

/** Outbox event for the hold's private room (`hold:{id}`). */
export async function publishHoldEvent(
  client: TxClient,
  holdId: string,
  eventType: 'hold.expired' | 'hold.expiring',
  payload: Record<string, unknown>,
): Promise<void> {
  await client.query(
    `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload)
     VALUES ('hold', $1, $2, $3::jsonb)`,
    [holdId, eventType, JSON.stringify({ holdId, ...payload })],
  );
}

/** The current show version (plain read, for error metadata). */
export async function currentVersion(client: TxClient, showId: string): Promise<number> {
  const { rows } = await client.query<{ v: string }>(
    `SELECT availability_version AS v FROM shows WHERE id = $1`,
    [showId],
  );
  return Number(rows[0]?.v ?? 0);
}

/** Seat labels for messages, e.g. "F7, F8". */
export async function seatLabels(client: TxClient, seatIds: readonly string[]): Promise<string[]> {
  if (seatIds.length === 0) return [];
  const { rows } = await client.query<{ display_label: string }>(
    `SELECT display_label FROM seats WHERE id = ANY($1::uuid[]) ORDER BY display_label`,
    [seatIds],
  );
  return rows.map((r) => r.display_label);
}

/**
 * The hold as the API returns it. A hold whose time has run out is reported as EXPIRED
 * even before the sweeper has marked it (expiry is a predicate, docs/07 §1).
 */
export async function readHoldView(client: TxClient, holdId: string): Promise<Hold | undefined> {
  const { rows } = await client.query<{
    id: string;
    status: HoldStatus;
    show_id: string;
    seat_ids: string[];
    expires_at: string;
    server_time: string;
    version: string;
    extensions_remaining: number;
  }>(
    `SELECT h.id,
            CASE WHEN h.status = 'ACTIVE' AND h.expires_at <= now() THEN 'EXPIRED'
                 ELSE h.status::text END AS status,
            h.show_id,
            ARRAY(SELECT i.seat_id::text FROM seat_hold_items i
                  WHERE i.hold_id = h.id AND i.removed_at IS NULL ORDER BY i.seat_id) AS seat_ids,
            ${isoSql('h.expires_at')} AS expires_at,
            ${isoSql('clock_timestamp()')} AS server_time,
            s.availability_version AS version,
            CASE WHEN h.status = 'ACTIVE' AND h.expires_at > now()
                   AND least(h.expires_at + make_interval(secs => $2),
                             h.created_at + make_interval(secs => $3)) > h.expires_at
                 THEN greatest(0, $4 - h.extensions_used) ELSE 0 END AS extensions_remaining
     FROM seat_holds h JOIN shows s ON s.id = h.show_id
     WHERE h.id = $1`,
    [holdId, HOLD_EXTENSION_SECONDS, HOLD_ABSOLUTE_CAP_SECONDS, HOLD_MAX_EXTENSIONS],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    holdId: row.id,
    status: row.status,
    showId: row.show_id,
    seatIds: row.seat_ids,
    expiresAt: row.expires_at,
    serverTime: row.server_time,
    availabilityVersion: Number(row.version),
    extensionsRemaining: Number(row.extensions_remaining),
  };
}

/** Owner and show of a hold, without locking (ownership checks for reads and sockets). */
export async function findHoldOwner(
  client: TxClient | { query: TxClient['query'] },
  holdId: string,
): Promise<{ userId: string | null; showId: string } | undefined> {
  const { rows } = await (client as TxClient).query<{ user_id: string | null; show_id: string }>(
    `SELECT user_id, show_id FROM seat_holds WHERE id = $1`,
    [holdId],
  );
  return rows[0] && { userId: rows[0].user_id, showId: rows[0].show_id };
}
