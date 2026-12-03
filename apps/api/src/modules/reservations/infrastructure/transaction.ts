import type pg from 'pg';
import { findPgError } from '../../../platform/database/pg-errors.js';
import { DomainError } from '../../../platform/http/domain-error.js';

/** A connection inside a reservation transaction. */
export type TxClient = pg.PoolClient | pg.Client;

/** SQLSTATEs the reservation engine treats specially. */
export const PG_LOCK = {
  /** `lock_timeout` elapsed while waiting for a row lock. */
  LOCK_NOT_AVAILABLE: '55P03',
  DEADLOCK_DETECTED: '40P01',
  /** `statement_timeout` elapsed. */
  QUERY_CANCELED: '57014',
} as const;

const DEADLOCK_RETRIES = 2;

/**
 * Runs `work` in one READ COMMITTED transaction with the engine's timeouts (docs/07 §4):
 * no lock wait longer than 2 s and no statement longer than 5 s, so a stuck transaction can
 * never block a show. Ordered locking makes deadlocks impossible between our own
 * transactions; should one ever be detected anyway, the whole transaction is retried.
 * Lock timeouts become 409 CONFLICT-style domain errors via `onLockTimeout`.
 */
export async function inReservationTransaction<T>(
  pool: pg.Pool,
  work: (client: TxClient) => Promise<T>,
  options: { onLockTimeout?: () => DomainError } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const client = await pool.connect();
    let released = false;
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '5s'`);
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {
        // The connection is broken; drop it from the pool instead of reusing it.
        client.release(true);
        released = true;
      });
      const code = findPgError(error)?.code;
      if (code === PG_LOCK.DEADLOCK_DETECTED && attempt < DEADLOCK_RETRIES) continue;
      if (code === PG_LOCK.LOCK_NOT_AVAILABLE && options.onLockTimeout) {
        throw options.onLockTimeout();
      }
      if (code === PG_LOCK.QUERY_CANCELED || code === PG_LOCK.LOCK_NOT_AVAILABLE) {
        throw new DomainError('SERVICE_UNAVAILABLE', {
          detail: 'The theatre is very busy right now. Try again in a moment.',
          cause: error,
        });
      }
      throw error;
    } finally {
      if (!released) client.release();
    }
  }
}

/** ISO-8601 UTC with milliseconds, formatted by PostgreSQL (one clock: the database's). */
export const isoSql = (expression: string) =>
  `to_char(${expression} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
