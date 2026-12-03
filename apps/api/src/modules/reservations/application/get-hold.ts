import type { Hold } from '@theatre-buddy/contracts';
import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import { readHoldView } from '../infrastructure/holds.repo.js';
import { ownerKeyOf } from './shared.js';

async function withClient<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    return await work(client);
  } finally {
    client.release();
  }
}

/** GET /holds/{holdId}: status and remaining time. Another customer's hold is NOT_FOUND. */
export async function getHold(
  pool: pg.Pool,
  input: { holdId: string; userId: string },
): Promise<Hold> {
  const owner = await pool.query<{ user_id: string | null }>(
    `SELECT user_id FROM seat_holds WHERE id = $1`,
    [input.holdId],
  );
  if (owner.rows[0]?.user_id !== input.userId) {
    throw new DomainError('NOT_FOUND', { detail: 'Reservation not found.' });
  }
  return (await withClient(pool, (client) => readHoldView(client, input.holdId)))!;
}

/**
 * GET /shows/{showId}/my-hold: the caller's live hold on a show, so a reload or a second
 * device continues the same reservation (docs/08 §4.6). Lapsed holds are not returned.
 */
export async function findMyHold(
  pool: pg.Pool,
  input: { showId: string; userId: string },
): Promise<Hold | null> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM seat_holds
     WHERE show_id = $1 AND owner_key = $2
       AND (status = 'CHECKOUT' OR (status = 'ACTIVE' AND expires_at > now()))`,
    [input.showId, ownerKeyOf(input.userId)],
  );
  const id = rows[0]?.id;
  if (!id) return null;
  return (await withClient(pool, (client) => readHoldView(client, id))) ?? null;
}
