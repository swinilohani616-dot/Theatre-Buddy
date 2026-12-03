import { createHash } from 'node:crypto';
import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { TxClient } from './transaction.js';

/** How long a completed response is replayed for. */
const RETENTION = '24 hours';
/**
 * An IN_PROGRESS key older than this belongs to a request that died mid-flight (the API
 * process crashed). It may be taken over; the `seat_holds (owner_key, idempotency_key)`
 * constraint still prevents a second hold.
 */
const STALE_AFTER = '30 seconds';

export type IdempotencyBegin =
  { kind: 'started' } | { kind: 'replay'; status: number; body: unknown };

/** SHA-256 of a canonical request description: same key + different request → 422. */
export function requestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/**
 * Claims an idempotency key before any work starts, in its own short autocommit statement
 * (docs/07 §5), so concurrent duplicates see IN_PROGRESS immediately.
 */
export async function beginIdempotent(
  pool: pg.Pool,
  ownerKey: string,
  key: string,
  hash: string,
): Promise<IdempotencyBegin> {
  const claimed = await pool.query(
    `INSERT INTO idempotency_keys (owner_key, key, request_hash, status, expires_at)
     VALUES ($1, $2, $3, 'IN_PROGRESS', now() + interval '${RETENTION}')
     ON CONFLICT (owner_key, key) DO UPDATE
       SET request_hash = EXCLUDED.request_hash, status = 'IN_PROGRESS', response_status = NULL,
           response_body = NULL, created_at = now(), expires_at = EXCLUDED.expires_at
       WHERE idempotency_keys.expires_at <= now()
          OR (idempotency_keys.status = 'IN_PROGRESS'
              AND idempotency_keys.request_hash = EXCLUDED.request_hash
              AND idempotency_keys.created_at < now() - interval '${STALE_AFTER}')
     RETURNING 1`,
    [ownerKey, key, hash],
  );
  if ((claimed.rowCount ?? 0) > 0) return { kind: 'started' };

  const { rows } = await pool.query<{
    request_hash: string;
    status: 'IN_PROGRESS' | 'COMPLETED';
    response_status: number | null;
    response_body: unknown;
  }>(
    `SELECT request_hash, status::text AS status, response_status, response_body
     FROM idempotency_keys WHERE owner_key = $1 AND key = $2`,
    [ownerKey, key],
  );
  const existing = rows[0];
  if (!existing) return beginIdempotent(pool, ownerKey, key, hash); // deleted meanwhile
  if (existing.request_hash !== hash) {
    throw new DomainError('IDEMPOTENCY_KEY_REUSED', {
      detail: 'This Idempotency-Key was used for a different request. Use a new key.',
    });
  }
  if (existing.status === 'IN_PROGRESS') {
    throw new DomainError('IDEMPOTENCY_IN_PROGRESS', {
      detail: 'The same request is still being processed. Retry in a moment.',
    });
  }
  return { kind: 'replay', status: existing.response_status ?? 200, body: existing.response_body };
}

/** Stores the response inside the transaction that did the work, so both commit together. */
export async function completeIdempotent(
  client: TxClient,
  ownerKey: string,
  key: string,
  status: number,
  body: unknown,
): Promise<void> {
  await client.query(
    `UPDATE idempotency_keys
     SET status = 'COMPLETED', response_status = $3, response_body = $4::jsonb
     WHERE owner_key = $1 AND key = $2`,
    [ownerKey, key, status, JSON.stringify(body)],
  );
}

/**
 * Forgets a key whose request failed, so a retry runs again: business failures (seat taken)
 * are not stored, because the outcome of a retry may legitimately differ.
 */
export async function abandonIdempotent(
  pool: pg.Pool,
  ownerKey: string,
  key: string,
): Promise<void> {
  await pool.query(
    `DELETE FROM idempotency_keys WHERE owner_key = $1 AND key = $2 AND status = 'IN_PROGRESS'`,
    [ownerKey, key],
  );
}
