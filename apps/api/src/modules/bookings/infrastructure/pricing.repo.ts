import type { CheckoutHold, TxClient } from '../../reservations/index.js';
import type { CouponRules, PricedSeat, PricingContext } from '../domain/pricing.js';
import type { Queryable } from './bookings.repo.js';

/** A priced seat plus the category id stored in the booking snapshot. */
export interface CheckoutSeat extends PricedSeat {
  categoryId: string;
}

export interface ShowPricing {
  context: PricingContext;
  seats: CheckoutSeat[];
}

/**
 * Everything the price depends on, read from the database (docs/07 §6: prices are computed on
 * the server only): the show's category prices, the theatre's tax rate, convenience fee and
 * currency, and the database clock as `now`.
 */
export async function loadShowPricing(client: TxClient, hold: CheckoutHold): Promise<ShowPricing> {
  const { rows: showRows } = await client.query<{
    venue_id: string;
    event_id: string;
    currency: string;
    tax_rate_bps: number;
    fee_minor: string;
    now: Date;
  }>(
    `SELECT v.id AS venue_id, s.event_id, v.currency, v.tax_rate_bps,
            v.convenience_fee_minor AS fee_minor, now() AS now
     FROM shows s JOIN halls h ON h.id = s.hall_id JOIN venues v ON v.id = h.venue_id
     WHERE s.id = $1`,
    [hold.showId],
  );
  const show = showRows[0];
  if (!show) throw new Error(`Show ${hold.showId} not found while pricing`);

  const { rows: prices } = await client.query<{
    category_id: string;
    name: string;
    price_minor: string;
  }>(
    `SELECT p.category_id, c.name, p.price_minor
     FROM show_category_prices p JOIN seat_categories c ON c.id = p.category_id
     WHERE p.show_id = $1`,
    [hold.showId],
  );
  const byCategory = new Map(prices.map((p) => [p.category_id, p]));
  const seats = hold.seats.map((seat) => {
    const price = byCategory.get(seat.categoryId);
    // open-sales requires a price for every category the layout uses (docs/04 §14).
    if (!price) throw new Error(`No price for category ${seat.categoryId} on show ${hold.showId}`);
    return {
      seatId: seat.seatId,
      categoryId: seat.categoryId,
      label: seat.label,
      category: price.name,
      priceMinor: Number(price.price_minor),
    };
  });
  // Customers read seats in label order (A1, A2, …), not by id.
  seats.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));

  return {
    context: {
      currency: show.currency,
      venueId: show.venue_id,
      eventId: show.event_id,
      taxRateBps: show.tax_rate_bps,
      convenienceFee: { type: 'FLAT', amountMinor: Number(show.fee_minor) },
      now: show.now,
    },
    seats,
  };
}

export interface LoadedCoupon {
  id: string;
  rules: CouponRules;
}

/**
 * Reads a coupon and its usage. With `lock`, the coupon row is locked FOR UPDATE first, so
 * usage counts cannot change until the checkout transaction commits: two checkouts racing
 * for the last use queue on this row and the second sees the first one's redemption.
 * RESERVED redemptions count towards the limits, so seats in checkout cannot oversubscribe.
 */
export async function loadCoupon(
  db: Queryable,
  code: string,
  options: { ownerKey: string; lock: boolean },
): Promise<LoadedCoupon | null> {
  const { rows } = await db.query<{
    id: string;
    code: string;
    discount_type: 'PERCENT' | 'FLAT';
    discount_value: string;
    max_discount_minor: string | null;
    min_order_minor: string | null;
    valid_from: Date | null;
    valid_until: Date | null;
    usage_limit_total: number | null;
    usage_limit_per_user: number | null;
    venue_id: string | null;
    event_id: string | null;
    status: 'ACTIVE' | 'INACTIVE';
  }>(
    `SELECT id, code::text AS code, discount_type::text AS discount_type, discount_value,
            max_discount_minor, min_order_minor, valid_from, valid_until, usage_limit_total,
            usage_limit_per_user, venue_id, event_id, status::text AS status
     FROM coupons WHERE code = $1 ${options.lock ? 'FOR UPDATE' : ''}`,
    [code],
  );
  const row = rows[0];
  if (!row) return null;
  const { rows: usage } = await db.query<{ total: number; mine: number }>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE owner_key = $2)::int AS mine
     FROM coupon_redemptions WHERE coupon_id = $1 AND status IN ('RESERVED', 'REDEEMED')`,
    [row.id, options.ownerKey],
  );
  const optional = (value: string | null) => (value === null ? null : Number(value));
  return {
    id: row.id,
    rules: {
      code: row.code,
      discount:
        row.discount_type === 'PERCENT'
          ? {
              type: 'PERCENT',
              percentBps: Number(row.discount_value),
              maxDiscountMinor: optional(row.max_discount_minor),
            }
          : { type: 'FLAT', amountMinor: Number(row.discount_value) },
      active: row.status === 'ACTIVE',
      minOrderMinor: optional(row.min_order_minor),
      validFrom: row.valid_from,
      validUntil: row.valid_until,
      venueId: row.venue_id,
      eventId: row.event_id,
      usage: {
        redeemedCount: usage[0]!.total,
        usageLimitTotal: row.usage_limit_total,
        ownerRedemptions: usage[0]!.mine,
        usageLimitPerUser: row.usage_limit_per_user,
      },
    },
  };
}

export async function insertCouponRedemption(
  client: TxClient,
  input: { couponId: string; bookingId: string; ownerKey: string },
): Promise<void> {
  await client.query(
    `INSERT INTO coupon_redemptions (coupon_id, booking_id, owner_key) VALUES ($1, $2, $3)`,
    [input.couponId, input.bookingId, input.ownerKey],
  );
}

/**
 * Moves a booking's coupon redemption and keeps `coupons.redeemed_count` equal to the number
 * of REDEEMED rows. The coupon row is locked by the UPDATE (after the seats and show rows,
 * consistently in every flow that calls this).
 */
export async function setCouponRedemption(
  client: TxClient,
  bookingId: string,
  to: 'REDEEMED' | 'RELEASED',
): Promise<void> {
  const { rows } = await client.query<{ coupon_id: string; was: string }>(
    `UPDATE coupon_redemptions r SET status = $2
     FROM (SELECT id, status::text AS was FROM coupon_redemptions WHERE booking_id = $1) old
     WHERE r.id = old.id AND r.status <> $2
     RETURNING r.coupon_id, old.was`,
    [bookingId, to],
  );
  const changed = rows[0];
  if (!changed) return;
  const delta = to === 'REDEEMED' ? 1 : changed.was === 'REDEEMED' ? -1 : 0;
  if (delta !== 0) {
    await client.query(`UPDATE coupons SET redeemed_count = redeemed_count + $2 WHERE id = $1`, [
      changed.coupon_id,
      delta,
    ]);
  }
}
