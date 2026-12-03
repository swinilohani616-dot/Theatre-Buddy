import type { BulkShowPricesRequest } from '@theatre-buddy/contracts';
import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { Actor } from '../../audit/audit.service.js';
import { recordAudit } from '../infrastructure/audit-sql.js';
import { assertCategoriesOfVenue } from './schedule-shows.js';
import type { VenueScope } from './venue-scope.js';

/** Prices can change until the show stops selling (docs/04 §11). */
const PRICEABLE = new Set(['SCHEDULED', 'ON_SALE']);

/**
 * PUT /admin/shows/prices: the pricing grid's bulk edit. The given categories get the given
 * price on every selected show; other categories keep theirs. All shows must belong to one
 * theatre the caller manages and still be priceable; one transaction, one audit record per
 * show with the prices before and after. Checkout re-prices under its own locks and reports
 * PRICE_CHANGED to a customer who saw the old price (docs/04 §8).
 */
export async function bulkSetPrices(
  pool: pg.Pool,
  scope: VenueScope,
  actor: Actor,
  input: BulkShowPricesRequest,
): Promise<{ updated: number }> {
  const { rows: found } = await pool.query<{
    id: string;
    status: string;
    venue_id: string;
    currency: string;
  }>(
    `SELECT s.id, s.status::text AS status, h.venue_id, v.currency
     FROM shows s JOIN halls h ON h.id = s.hall_id JOIN venues v ON v.id = h.venue_id
     WHERE s.id = ANY($1::uuid[])`,
    [input.showIds],
  );
  if (found.length !== input.showIds.length) {
    throw new DomainError('NOT_FOUND', { detail: 'Some of those shows do not exist.' });
  }
  const venues = new Set(found.map((s) => s.venue_id));
  if (venues.size > 1) {
    throw new DomainError('VALIDATION_FAILED', {
      detail: 'Edit prices for one theatre at a time.',
      fields: [{ path: 'showIds', message: 'All shows must belong to one theatre' }],
    });
  }
  const venueId = found[0]!.venue_id;
  scope.assertCanManage(venueId);
  const locked = found.filter((s) => !PRICEABLE.has(s.status));
  if (locked.length > 0) {
    throw new DomainError('INVALID_STATE_TRANSITION', {
      detail: 'Prices can only be changed before sales close.',
      meta: { showIds: locked.map((s) => s.id) },
    });
  }
  await assertCategoriesOfVenue(
    pool,
    venueId,
    input.prices.map((p) => p.categoryId),
  );

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const show of [...found].sort((a, b) => a.id.localeCompare(b.id))) {
      // Re-checked under the row lock: a show closed meanwhile is refused, not repriced.
      const { rows: current } = await client.query<{ status: string }>(
        `SELECT status::text AS status FROM shows WHERE id = $1 FOR UPDATE`,
        [show.id],
      );
      if (!PRICEABLE.has(current[0]!.status)) {
        throw new DomainError('INVALID_STATE_TRANSITION', {
          detail: 'A show stopped selling meanwhile. Reload and try again.',
          meta: { showIds: [show.id] },
        });
      }
      const before = await pricesOf(client, show.id);
      await client.query(
        `INSERT INTO show_category_prices (show_id, category_id, price_minor, currency)
         SELECT $1, p.category_id, p.price, $2
         FROM jsonb_to_recordset($3::jsonb) AS p(category_id uuid, price bigint)
         ON CONFLICT (show_id, category_id) DO UPDATE SET price_minor = excluded.price_minor`,
        [
          show.id,
          show.currency,
          JSON.stringify(
            input.prices.map((p) => ({ category_id: p.categoryId, price: p.amountMinor })),
          ),
        ],
      );
      await recordAudit(client, actor, {
        action: 'show.prices.update',
        entityType: 'show',
        entityId: show.id,
        before,
        after: await pricesOf(client, show.id),
      });
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  return { updated: found.length };
}

async function pricesOf(client: pg.PoolClient, showId: string) {
  const { rows } = await client.query<{ category_id: string; price_minor: string }>(
    `SELECT category_id, price_minor FROM show_category_prices WHERE show_id = $1
     ORDER BY category_id`,
    [showId],
  );
  return rows.map((r) => ({ categoryId: r.category_id, amountMinor: Number(r.price_minor) }));
}
