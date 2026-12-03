import {
  createCouponSchema,
  type CreateCouponInput,
  updateCouponSchema,
} from '@theatre-buddy/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  calculatePrice,
  couponDiscountMinor,
  couponRejection,
  type PricingContext,
} from '../../bookings/domain/pricing.js';
import { loadCoupon } from '../../bookings/infrastructure/pricing.repo.js';
import { toCouponRules, toStoredDiscount, type StoredCoupon } from './coupon-rules.js';

const VENUE = '0190f0a0-0000-7000-8000-0000000000a1';
const EVENT = '0190f0a0-0000-7000-8000-0000000000e1';

const context = (now: Date): PricingContext => ({
  currency: 'INR',
  venueId: VENUE,
  eventId: EVENT,
  taxRateBps: 1800,
  convenienceFee: { type: 'FLAT', amountMinor: 3000 },
  now,
});

const base: CreateCouponInput = {
  code: 'save10',
  description: null,
  discount: { type: 'PERCENT', percentBps: 1000, maxDiscountMinor: 15000 },
  minOrderMinor: null,
  validFrom: null,
  validUntil: null,
  usageLimitTotal: null,
  usageLimitPerUser: null,
  venueId: null,
  eventId: null,
};

function stored(input: CreateCouponInput): StoredCoupon {
  const parsed = createCouponSchema.parse(input);
  return {
    code: parsed.code,
    status: parsed.status,
    ...toStoredDiscount(parsed.discount),
    minOrderMinor: parsed.minOrderMinor,
    validFrom: parsed.validFrom ? new Date(parsed.validFrom) : null,
    validUntil: parsed.validUntil ? new Date(parsed.validUntil) : null,
    venueId: parsed.venueId,
    eventId: parsed.eventId,
  };
}

const rejected = (input: Partial<CreateCouponInput>) =>
  createCouponSchema.safeParse({ ...base, ...input }).success === false;

describe('coupon validation mirrors the pricing rules', () => {
  it('upper-cases codes like checkout does', () => {
    expect(createCouponSchema.parse(base).code).toBe('SAVE10');
  });

  it('rejects percentages pricing or the database would refuse', () => {
    const percent = (percentBps: number, maxDiscountMinor: number | null = null) => ({
      discount: { type: 'PERCENT' as const, percentBps, maxDiscountMinor },
    });
    expect(rejected(percent(0))).toBe(true); // DB CHECK: 1–10000
    expect(rejected(percent(10_001))).toBe(true); // pricing assertBps
    expect(rejected(percent(12.5))).toBe(true); // whole basis points only
    expect(rejected(percent(1000, 0))).toBe(true); // DB CHECK: cap > 0
    expect(rejected(percent(1000, 1.5))).toBe(true); // pricing assertMinor
    expect(rejected(percent(1))).toBe(false);
    expect(rejected(percent(10_000))).toBe(false);
  });

  it('rejects flat amounts that are not positive whole minor units', () => {
    const flat = (amountMinor: number) => ({ discount: { type: 'FLAT' as const, amountMinor } });
    expect(rejected(flat(0))).toBe(true);
    expect(rejected(flat(-100))).toBe(true);
    expect(rejected(flat(99.5))).toBe(true);
    expect(rejected(flat(Number.MAX_SAFE_INTEGER + 1))).toBe(true);
    expect(rejected(flat(10_000))).toBe(false);
  });

  it('rejects negative minimum orders, empty windows and zero usage limits', () => {
    expect(rejected({ minOrderMinor: -1 })).toBe(true);
    expect(rejected({ minOrderMinor: 0 })).toBe(false);
    const at = '2026-12-10T00:00:00Z';
    expect(rejected({ validFrom: at, validUntil: at })).toBe(true); // end is exclusive
    expect(rejected({ validFrom: at, validUntil: '2026-12-09T00:00:00Z' })).toBe(true);
    expect(rejected({ usageLimitTotal: 0 })).toBe(true);
    expect(rejected({ usageLimitPerUser: 0 })).toBe(true);
    expect(rejected({ usageLimitPerUser: 1, usageLimitTotal: 1 })).toBe(false);
  });

  it('checks the window on partial updates too', () => {
    expect(
      updateCouponSchema.safeParse({
        validFrom: '2026-12-10T00:00:00Z',
        validUntil: '2026-12-01T00:00:00Z',
      }).success,
    ).toBe(false);
    expect(updateCouponSchema.safeParse({}).success).toBe(false);
    expect(updateCouponSchema.safeParse({ status: 'INACTIVE' }).success).toBe(true);
  });

  it('applies the window as pricing does: start inclusive, end exclusive', () => {
    const rules = toCouponRules(
      stored({ ...base, validFrom: '2026-12-10T00:00:00Z', validUntil: '2026-12-11T00:00:00Z' }),
    );
    const at = (iso: string) => couponRejection(rules, context(new Date(iso)), 50_000);
    expect(at('2026-12-09T23:59:59Z')).toBe('NOT_STARTED');
    expect(at('2026-12-10T00:00:00Z')).toBeNull();
    expect(at('2026-12-11T00:00:00Z')).toBe('EXPIRED');
  });

  it('scopes to the theatre and movie, and checks the minimum order', () => {
    const rules = toCouponRules(
      stored({ ...base, venueId: VENUE, eventId: EVENT, minOrderMinor: 50_000 }),
    );
    const now = new Date('2026-12-10T00:00:00Z');
    expect(couponRejection(rules, context(now), 50_000)).toBeNull();
    expect(couponRejection(rules, context(now), 49_999)).toBe('MIN_ORDER_NOT_MET');
    expect(couponRejection(rules, { ...context(now), venueId: EVENT }, 50_000)).toBe(
      'WRONG_THEATRE',
    );
    expect(couponRejection(rules, { ...context(now), eventId: VENUE }, 50_000)).toBe('WRONG_MOVIE');
  });

  it('prices every coupon the admin form accepts without a pricing input error', () => {
    const discount = fc.oneof(
      fc.record({
        type: fc.constant('PERCENT' as const),
        percentBps: fc.integer({ min: 1, max: 10_000 }),
        maxDiscountMinor: fc.option(fc.integer({ min: 1, max: 10_000_000 }), { nil: null }),
      }),
      fc.record({
        type: fc.constant('FLAT' as const),
        amountMinor: fc.integer({ min: 1, max: 10_000_000 }),
      }),
    );
    fc.assert(
      fc.property(
        discount,
        fc.array(fc.integer({ min: 0, max: 2_000_000 }), { minLength: 1, maxLength: 10 }),
        (d, prices) => {
          const rules = toCouponRules(stored({ ...base, discount: d }));
          const seats = prices.map((priceMinor, i) => ({
            seatId: `s${i}`,
            label: `A${i + 1}`,
            category: 'Regular',
            priceMinor,
          }));
          const price = calculatePrice(seats, context(new Date()), { code: rules.code, rules });
          const subtotal = prices.reduce((a, b) => a + b, 0);
          expect(price.coupon).toEqual({ code: 'SAVE10', applied: true });
          expect(price.discountMinor).toBe(couponDiscountMinor(rules.discount, subtotal));
          expect(price.discountMinor).toBeLessThanOrEqual(subtotal);
        },
      ),
    );
  });

  it('builds the same rules as checkout reads from the database', async () => {
    const coupon = stored({
      ...base,
      minOrderMinor: 20_000,
      validFrom: '2026-12-01T00:00:00Z',
      validUntil: '2027-01-01T00:00:00Z',
      venueId: VENUE,
      eventId: EVENT,
    });
    // A fake database answering loadCoupon's two queries with this coupon's stored row.
    const db = {
      query: (text: string) =>
        Promise.resolve({
          rows: text.includes('FROM coupons')
            ? [
                {
                  id: 'c1',
                  code: coupon.code,
                  discount_type: coupon.discountType,
                  discount_value: String(coupon.discountValue),
                  max_discount_minor:
                    coupon.maxDiscountMinor === null ? null : String(coupon.maxDiscountMinor),
                  min_order_minor: String(coupon.minOrderMinor),
                  valid_from: coupon.validFrom,
                  valid_until: coupon.validUntil,
                  usage_limit_total: null,
                  usage_limit_per_user: null,
                  venue_id: coupon.venueId,
                  event_id: coupon.eventId,
                  status: coupon.status,
                },
              ]
            : [{ total: 0, mine: 0 }],
        }),
    } as unknown as Parameters<typeof loadCoupon>[0];
    const loaded = await loadCoupon(db, coupon.code, { ownerKey: 'u', lock: false });
    const { usage: _usage, ...checkoutRules } = loaded!.rules;
    expect(checkoutRules).toEqual(toCouponRules(coupon));
  });
});
