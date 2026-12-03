/**
 * Server-side booking price calculation (docs/07 §6, docs/01 A9). Pure: no I/O, no clock
 * access (the caller passes `now`), integer minor units only.
 *
 * Order of operations:
 *   subtotal = Σ seat prices
 *   discount = coupon applied to subtotal, capped, never more than subtotal
 *   fee      = convenience fee per booking (flat, or basis points of subtotal − discount)
 *   tax      = taxRateBps of (subtotal − discount + fee)
 *   total    = subtotal − discount + fee + tax
 *
 * Rounding rule: every percentage (PERCENT coupons, percentage fees, tax) is computed exactly
 * with BigInt and rounded **half up** to a whole minor unit (₹0.005 → ₹0.01). Each component
 * is rounded once; the total is the exact sum of the rounded components, so the identity
 * `total = subtotal − discount + fee + tax` always holds (and matches the bookings CHECK
 * constraint in docs/03).
 */
import type { CouponRejectionReason, QuoteResponse } from '@theatre-buddy/contracts';

export const BPS_DENOMINATOR = 10_000;

export interface PricedSeat {
  seatId: string;
  label: string;
  /** Category name as shown to customers, e.g. "Premium". */
  category: string;
  priceMinor: number;
}

export type CouponDiscount =
  /** `percentBps`: 1000 = 10 %. `maxDiscountMinor` caps the discount. */
  | { type: 'PERCENT'; percentBps: number; maxDiscountMinor?: number | null }
  | { type: 'FLAT'; amountMinor: number };

export interface CouponRules {
  code: string;
  discount: CouponDiscount;
  active: boolean;
  /** Minimum subtotal (before discount) for the coupon to apply. */
  minOrderMinor?: number | null;
  /** Inclusive start, exclusive end. */
  validFrom?: Date | null;
  validUntil?: Date | null;
  /** When set, the coupon only applies at this theatre (venue). */
  venueId?: string | null;
  /** When set, the coupon only applies to this movie (event). */
  eventId?: string | null;
  /**
   * Usage limits. Counts come from the database (read under `FOR UPDATE` at checkout); the
   * comparison is pure. Omit for quotes if counts are not loaded.
   */
  usage?: {
    redeemedCount: number;
    usageLimitTotal?: number | null;
    /** Redemptions by this owner that are RESERVED or REDEEMED. */
    ownerRedemptions: number;
    usageLimitPerUser?: number | null;
  };
}

export type ConvenienceFee =
  { type: 'FLAT'; amountMinor: number } | { type: 'PERCENT'; bps: number };

export interface PricingContext {
  currency: string;
  venueId: string;
  eventId: string;
  /** Venue tax rate in basis points (0–10000), docs/03 `venues.tax_rate_bps`. */
  taxRateBps: number;
  /** Per booking. docs/03 `venues.convenience_fee_minor` is the FLAT case. */
  convenienceFee: ConvenienceFee;
  now: Date;
}

export interface PriceLine extends PricedSeat {
  /**
   * This seat's share of the discount (largest-remainder allocation, proportional to price).
   * Lines' shares add up exactly to the booking discount; useful for per-seat refunds.
   */
  discountMinor: number;
}

export type CouponOutcome =
  { code: string; applied: true } | { code: string; applied: false; reason: CouponRejectionReason };

export interface PriceBreakdown {
  currency: string;
  lines: PriceLine[];
  subtotalMinor: number;
  discountMinor: number;
  feeMinor: number;
  taxMinor: number;
  totalMinor: number;
  /** null when no coupon was offered. */
  coupon: CouponOutcome | null;
}

/** Programming errors (bad inputs from our own code or data), never customer errors. */
export class PricingInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PricingInputError';
  }
}

function isSet(value: number | null | undefined): value is number {
  return value !== null && value !== undefined;
}

function assertMinor(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new PricingInputError(`${name} must be a non-negative safe integer, got ${value}`);
  }
}

function assertBps(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0 || value > BPS_DENOMINATOR) {
    throw new PricingInputError(`${name} must be an integer between 0 and 10000, got ${value}`);
  }
}

/**
 * `amount × bps / 10000`, rounded half up, exact for any safe-integer amount.
 * Both inputs are non-negative, so "half up" and "half away from zero" coincide.
 */
export function applyBps(amountMinor: number, bps: number): number {
  assertMinor(amountMinor, 'amountMinor');
  assertBps(bps, 'bps');
  const numerator = BigInt(amountMinor) * BigInt(bps);
  const denominator = BigInt(BPS_DENOMINATOR);
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return Number(remainder * 2n >= denominator ? quotient + 1n : quotient);
}

/**
 * Splits `total` across `weights` in proportion, in whole units, so the parts add up exactly
 * (largest-remainder method; ties go to the earlier index). All-zero weights → all zeros
 * (only valid when total is 0).
 */
export function allocateProportionally(total: number, weights: number[]): number[] {
  assertMinor(total, 'total');
  const weightSum = weights.reduce((sum, w) => sum + BigInt(w), 0n);
  if (weightSum === 0n) {
    if (total !== 0)
      throw new PricingInputError('Cannot allocate a non-zero total to zero weights');
    return weights.map(() => 0);
  }
  const big = BigInt(total);
  const parts = weights.map((w) => (big * BigInt(w)) / weightSum);
  const remainders = weights.map((w, index) => ({ index, rem: (big * BigInt(w)) % weightSum }));
  let left = Number(big - parts.reduce((s, p) => s + p, 0n));
  remainders.sort((a, b) => (a.rem === b.rem ? a.index - b.index : a.rem > b.rem ? -1 : 1));
  for (const { index } of remainders) {
    if (left === 0) break;
    parts[index] = (parts[index] ?? 0n) + 1n;
    left -= 1;
  }
  return parts.map(Number);
}

/** Checks whether a coupon may be used; returns the first failing rule, or null. */
export function couponRejection(
  coupon: CouponRules,
  context: Pick<PricingContext, 'venueId' | 'eventId' | 'now'>,
  subtotalMinor: number,
): CouponRejectionReason | null {
  if (!coupon.active) return 'INACTIVE';
  const now = context.now.getTime();
  if (coupon.validFrom && now < coupon.validFrom.getTime()) return 'NOT_STARTED';
  if (coupon.validUntil && now >= coupon.validUntil.getTime()) return 'EXPIRED';
  if (coupon.venueId && coupon.venueId !== context.venueId) return 'WRONG_THEATRE';
  if (coupon.eventId && coupon.eventId !== context.eventId) return 'WRONG_MOVIE';
  if (isSet(coupon.minOrderMinor) && subtotalMinor < coupon.minOrderMinor) {
    return 'MIN_ORDER_NOT_MET';
  }
  const usage = coupon.usage;
  if (usage) {
    if (isSet(usage.usageLimitTotal) && usage.redeemedCount >= usage.usageLimitTotal) {
      return 'USAGE_LIMIT_REACHED';
    }
    if (isSet(usage.usageLimitPerUser) && usage.ownerRedemptions >= usage.usageLimitPerUser) {
      return 'USAGE_LIMIT_REACHED';
    }
  }
  return null;
}

/** Discount for an eligible coupon: never negative, never above the subtotal. */
export function couponDiscountMinor(discount: CouponDiscount, subtotalMinor: number): number {
  let amount: number;
  if (discount.type === 'PERCENT') {
    amount = applyBps(subtotalMinor, discount.percentBps);
    if (isSet(discount.maxDiscountMinor)) {
      assertMinor(discount.maxDiscountMinor, 'maxDiscountMinor');
      amount = Math.min(amount, discount.maxDiscountMinor);
    }
  } else {
    assertMinor(discount.amountMinor, 'coupon amountMinor');
    amount = discount.amountMinor;
  }
  return Math.min(amount, subtotalMinor);
}

/**
 * Prices a set of seats.
 *
 * `coupon` semantics:
 * - `undefined`: no coupon offered → `coupon: null` in the result.
 * - `{ code, rules: null }`: a code was offered but does not exist → not applied, NOT_FOUND.
 * - `{ code, rules }`: applied when every rule passes; otherwise not applied with the reason.
 *
 * A rejected coupon never throws: quotes show the reason, and checkout turns it into
 * `422 COUPON_INVALID`.
 */
export function calculatePrice(
  seats: readonly PricedSeat[],
  context: PricingContext,
  coupon?: { code: string; rules: CouponRules | null },
): PriceBreakdown {
  if (seats.length === 0) throw new PricingInputError('At least one seat is required');
  assertBps(context.taxRateBps, 'taxRateBps');
  if (context.convenienceFee.type === 'FLAT') {
    assertMinor(context.convenienceFee.amountMinor, 'convenienceFee.amountMinor');
  } else {
    assertBps(context.convenienceFee.bps, 'convenienceFee.bps');
  }
  if (coupon?.rules?.discount.type === 'PERCENT') {
    assertBps(coupon.rules.discount.percentBps, 'percentBps');
  }
  for (const seat of seats) assertMinor(seat.priceMinor, `price of seat ${seat.label}`);

  const subtotalMinor = seats.reduce((sum, seat) => sum + seat.priceMinor, 0);
  assertMinor(subtotalMinor, 'subtotal');

  let discountMinor = 0;
  let outcome: CouponOutcome | null = null;
  if (coupon) {
    if (!coupon.rules) {
      outcome = { code: coupon.code, applied: false, reason: 'NOT_FOUND' };
    } else {
      const reason = couponRejection(coupon.rules, context, subtotalMinor);
      if (reason) {
        outcome = { code: coupon.code, applied: false, reason };
      } else {
        discountMinor = couponDiscountMinor(coupon.rules.discount, subtotalMinor);
        outcome = { code: coupon.code, applied: true };
      }
    }
  }

  const discounted = subtotalMinor - discountMinor;
  const feeMinor =
    context.convenienceFee.type === 'FLAT'
      ? context.convenienceFee.amountMinor
      : applyBps(discounted, context.convenienceFee.bps);
  const taxMinor = applyBps(discounted + feeMinor, context.taxRateBps);
  const totalMinor = discounted + feeMinor + taxMinor;
  assertMinor(totalMinor, 'total');

  const shares = allocateProportionally(
    discountMinor,
    seats.map((seat) => seat.priceMinor),
  );
  const lines = seats.map((seat, index) => ({ ...seat, discountMinor: shares[index] ?? 0 }));

  return {
    currency: context.currency,
    lines,
    subtotalMinor,
    discountMinor,
    feeMinor,
    taxMinor,
    totalMinor,
    coupon: outcome,
  };
}

/** Maps a breakdown to the `POST /bookings/quote` response (docs/04 §8). */
export function toQuoteResponse(price: PriceBreakdown): QuoteResponse {
  const money = (amountMinor: number) => ({ amountMinor, currency: price.currency });
  return {
    lines: price.lines.map((line) => ({
      seatId: line.seatId,
      label: line.label,
      category: line.category,
      price: money(line.priceMinor),
    })),
    subtotal: money(price.subtotalMinor),
    discount: money(price.discountMinor),
    fees: money(price.feeMinor),
    tax: money(price.taxMinor),
    total: money(price.totalMinor),
    coupon: price.coupon,
  };
}
