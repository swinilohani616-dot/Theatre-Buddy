import type { CouponDiscountInput } from '@theatre-buddy/contracts';
import type { CouponRules } from '../../bookings/domain/pricing.js';

/** How a discount is stored (docs/03 §6 `coupons`): basis points or minor units in one column. */
export interface StoredDiscount {
  discountType: 'PERCENT' | 'FLAT';
  discountValue: number;
  maxDiscountMinor: number | null;
}

/** The coupon columns pricing reads (see `loadCoupon` in bookings/infrastructure/pricing.repo). */
export interface StoredCoupon extends StoredDiscount {
  code: string;
  status: 'ACTIVE' | 'INACTIVE';
  minOrderMinor: number | null;
  validFrom: Date | null;
  validUntil: Date | null;
  venueId: string | null;
  eventId: string | null;
}

export function toStoredDiscount(discount: CouponDiscountInput): StoredDiscount {
  return discount.type === 'PERCENT'
    ? {
        discountType: 'PERCENT',
        discountValue: discount.percentBps,
        maxDiscountMinor: discount.maxDiscountMinor,
      }
    : { discountType: 'FLAT', discountValue: discount.amountMinor, maxDiscountMinor: null };
}

export function fromStoredDiscount(stored: StoredDiscount): CouponDiscountInput {
  return stored.discountType === 'PERCENT'
    ? {
        type: 'PERCENT',
        percentBps: stored.discountValue,
        maxDiscountMinor: stored.maxDiscountMinor,
      }
    : { type: 'FLAT', amountMinor: stored.discountValue };
}

/**
 * The rules checkout will apply to a stored coupon, built exactly as `loadCoupon` builds
 * them. The unit tests use it to hold the admin validation (contracts `createCouponSchema`),
 * the storage mapping above and the pricing functions together.
 */
export function toCouponRules(coupon: StoredCoupon): Omit<CouponRules, 'usage'> {
  return {
    code: coupon.code,
    discount: fromStoredDiscount(coupon),
    active: coupon.status === 'ACTIVE',
    minOrderMinor: coupon.minOrderMinor,
    validFrom: coupon.validFrom,
    validUntil: coupon.validUntil,
    venueId: coupon.venueId,
    eventId: coupon.eventId,
  };
}
