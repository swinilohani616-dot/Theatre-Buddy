import { quoteResponseSchema } from '@theatre-buddy/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  allocateProportionally,
  applyBps,
  calculatePrice,
  couponDiscountMinor,
  PricingInputError,
  toQuoteResponse,
  type CouponRules,
  type PricedSeat,
  type PricingContext,
} from './pricing.js';

const NOW = new Date('2026-12-20T12:00:00Z');
const VENUE = 'venue-1';
const EVENT = 'event-1';

function seats(...prices: number[]): PricedSeat[] {
  return prices.map((priceMinor, i) => ({
    seatId: `seat-${i}`,
    label: `G${i + 1}`,
    category: 'Premium',
    priceMinor,
  }));
}

function context(overrides: Partial<PricingContext> = {}): PricingContext {
  return {
    currency: 'INR',
    venueId: VENUE,
    eventId: EVENT,
    taxRateBps: 1800,
    convenienceFee: { type: 'FLAT', amountMinor: 5000 },
    now: NOW,
    ...overrides,
  };
}

function coupon(overrides: Partial<CouponRules> = {}): CouponRules {
  return {
    code: 'WEEKEND10',
    discount: { type: 'PERCENT', percentBps: 1000 },
    active: true,
    ...overrides,
  };
}

describe('applyBps (round half up)', () => {
  it('rounds .5 up and below .5 down', () => {
    expect(applyBps(5, 1000)).toBe(1); // 0.5 → 1
    expect(applyBps(4, 1000)).toBe(0); // 0.4 → 0
    expect(applyBps(15, 1000)).toBe(2); // 1.5 → 2
    expect(applyBps(25, 1000)).toBe(3); // 2.5 → 3 (half up, not banker's rounding)
    expect(applyBps(1, 4999)).toBe(0); // 0.4999 → 0
    expect(applyBps(1, 5000)).toBe(1); // 0.5 → 1
    expect(applyBps(3333, 1800)).toBe(600); // 599.94 → 600
  });

  it('is exact at the safe-integer limit (no floating point)', () => {
    const big = Number.MAX_SAFE_INTEGER; // 9007199254740991
    expect(applyBps(big, 10_000)).toBe(big);
    expect(applyBps(big, 5000)).toBe(4503599627370496); // 4503599627370495.5 → up
    expect(applyBps(0, 10_000)).toBe(0);
  });

  it('rejects fractional, negative and out-of-range inputs', () => {
    expect(() => applyBps(1.5, 100)).toThrow(PricingInputError);
    expect(() => applyBps(-1, 100)).toThrow(PricingInputError);
    expect(() => applyBps(100, 10_001)).toThrow(PricingInputError);
    expect(() => applyBps(100, 12.5)).toThrow(PricingInputError);
  });
});

describe('allocateProportionally', () => {
  it('splits exactly with largest remainders, ties to the earlier line', () => {
    expect(allocateProportionally(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateProportionally(10, [35000, 35000, 20000])).toEqual([4, 4, 2]);
    expect(allocateProportionally(0, [0, 0])).toEqual([0, 0]);
    expect(() => allocateProportionally(1, [0, 0])).toThrow(PricingInputError);
  });
});

describe('calculatePrice', () => {
  it('reproduces the docs/04 §8 example lines (five Premium seats, WEEKEND10)', () => {
    const price = calculatePrice(seats(35000, 35000, 35000, 35000, 35000), context(), {
      code: 'WEEKEND10',
      rules: coupon(),
    });
    expect(price.subtotalMinor).toBe(175000);
    expect(price.discountMinor).toBe(17500);
    expect(price.feeMinor).toBe(5000);
    // Tax is on (subtotal − discount + fee): 18 % of 162,500 = 29,250. The docs/04 example
    // (28,350) taxed the fee-less amount; see the Phase 7a implementation notes in docs/07.
    expect(price.taxMinor).toBe(29250);
    expect(price.totalMinor).toBe(191750);
    expect(price.coupon).toEqual({ code: 'WEEKEND10', applied: true });
    expect(price.lines.map((l) => l.discountMinor)).toEqual([3500, 3500, 3500, 3500, 3500]);
  });

  it('prices without coupon, fee or tax', () => {
    const price = calculatePrice(
      seats(25000, 18000),
      context({ taxRateBps: 0, convenienceFee: { type: 'FLAT', amountMinor: 0 } }),
    );
    expect(price).toMatchObject({
      subtotalMinor: 43000,
      discountMinor: 0,
      feeMinor: 0,
      taxMinor: 0,
      totalMinor: 43000,
      coupon: null,
    });
  });

  it('rounds tax half up on odd amounts', () => {
    // 18 % of 333 = 59.94 → 60; 18 % of 25 = 4.5 → 5
    const noFee = context({ convenienceFee: { type: 'FLAT', amountMinor: 0 } });
    expect(calculatePrice(seats(333), noFee).taxMinor).toBe(60);
    expect(calculatePrice(seats(25), noFee).taxMinor).toBe(5);
    expect(calculatePrice(seats(1), noFee).taxMinor).toBe(0); // 0.18 → 0
    expect(calculatePrice(seats(3), noFee).taxMinor).toBe(1); // 0.54 → 1
  });

  it('supports a percentage convenience fee on the discounted amount', () => {
    const price = calculatePrice(
      seats(10000, 10000),
      context({ convenienceFee: { type: 'PERCENT', bps: 250 }, taxRateBps: 0 }),
      { code: 'FLAT50', rules: coupon({ discount: { type: 'FLAT', amountMinor: 5000 } }) },
    );
    // (20000 − 5000) × 2.5 % = 375
    expect(price.feeMinor).toBe(375);
    expect(price.totalMinor).toBe(15375);
  });

  describe('coupons', () => {
    it('caps a percentage discount', () => {
      const price = calculatePrice(seats(100000), context(), {
        code: 'BIG50',
        rules: coupon({ discount: { type: 'PERCENT', percentBps: 5000, maxDiscountMinor: 20000 } }),
      });
      expect(price.discountMinor).toBe(20000);
    });

    it('never discounts below zero (flat larger than subtotal, 100 %)', () => {
      const flat = calculatePrice(seats(3000), context({ taxRateBps: 1800 }), {
        code: 'FREE',
        rules: coupon({ discount: { type: 'FLAT', amountMinor: 999999 } }),
      });
      expect(flat.discountMinor).toBe(3000);
      // Fee and its tax still apply: 5000 + 900
      expect(flat.totalMinor).toBe(5900);

      const all = calculatePrice(seats(3000), context(), {
        code: 'ALL',
        rules: coupon({ discount: { type: 'PERCENT', percentBps: 10_000 } }),
      });
      expect(all.discountMinor).toBe(3000);
    });

    it('rounds a percentage discount half up', () => {
      // 12.5 % of 333 = 41.625 → 42
      expect(couponDiscountMinor({ type: 'PERCENT', percentBps: 1250 }, 333)).toBe(42);
      // 10 % of 5 = 0.5 → 1
      expect(couponDiscountMinor({ type: 'PERCENT', percentBps: 1000 }, 5)).toBe(1);
    });

    it.each([
      ['inactive', coupon({ active: false }), 'INACTIVE'],
      ['not started', coupon({ validFrom: new Date('2026-12-21T00:00:00Z') }), 'NOT_STARTED'],
      ['expired (end is exclusive)', coupon({ validUntil: NOW }), 'EXPIRED'],
      ['other theatre', coupon({ venueId: 'venue-2' }), 'WRONG_THEATRE'],
      ['other movie', coupon({ eventId: 'event-2' }), 'WRONG_MOVIE'],
      ['minimum order', coupon({ minOrderMinor: 70001 }), 'MIN_ORDER_NOT_MET'],
      [
        'total limit',
        coupon({ usage: { redeemedCount: 100, usageLimitTotal: 100, ownerRedemptions: 0 } }),
        'USAGE_LIMIT_REACHED',
      ],
      [
        'per-user limit',
        coupon({ usage: { redeemedCount: 0, ownerRedemptions: 1, usageLimitPerUser: 1 } }),
        'USAGE_LIMIT_REACHED',
      ],
    ] as const)('rejects a coupon: %s', (_name, rules, reason) => {
      const price = calculatePrice(seats(35000, 35000), context(), { code: rules.code, rules });
      expect(price.coupon).toEqual({ code: rules.code, applied: false, reason });
      expect(price.discountMinor).toBe(0);
    });

    it('accepts boundary values (start inclusive, minimum order equal, scoped match)', () => {
      const rules = coupon({
        validFrom: NOW,
        validUntil: new Date(NOW.getTime() + 1),
        minOrderMinor: 70000,
        venueId: VENUE,
        eventId: EVENT,
        usage: {
          redeemedCount: 99,
          usageLimitTotal: 100,
          ownerRedemptions: 0,
          usageLimitPerUser: 1,
        },
      });
      const price = calculatePrice(seats(35000, 35000), context(), { code: rules.code, rules });
      expect(price.coupon).toEqual({ code: rules.code, applied: true });
      expect(price.discountMinor).toBe(7000);
    });

    it('reports unknown codes as NOT_FOUND', () => {
      const price = calculatePrice(seats(100), context(), { code: 'NOPE', rules: null });
      expect(price.coupon).toEqual({ code: 'NOPE', applied: false, reason: 'NOT_FOUND' });
    });
  });

  it('rejects invalid inputs', () => {
    expect(() => calculatePrice([], context())).toThrow(/At least one seat/);
    expect(() => calculatePrice(seats(-1), context())).toThrow(PricingInputError);
    expect(() => calculatePrice(seats(10.5), context())).toThrow(PricingInputError);
    expect(() => calculatePrice(seats(100), context({ taxRateBps: 10_001 }))).toThrow(
      PricingInputError,
    );
    expect(() =>
      calculatePrice(seats(100), context({ convenienceFee: { type: 'FLAT', amountMinor: -5 } })),
    ).toThrow(PricingInputError);
  });

  it('maps to the quote contract', () => {
    const price = calculatePrice(seats(35000), context(), { code: 'X1Y', rules: null });
    const response = toQuoteResponse(price);
    expect(quoteResponseSchema.parse(response)).toEqual(response);
    expect(response.total).toEqual({ amountMinor: price.totalMinor, currency: 'INR' });
    expect(response.lines[0]).toEqual({
      seatId: 'seat-0',
      label: 'G1',
      category: 'Premium',
      price: { amountMinor: 35000, currency: 'INR' },
    });
  });
});

describe('calculatePrice properties', () => {
  const price = fc.integer({ min: 0, max: 5_000_000 });
  const bps = fc.integer({ min: 0, max: 10_000 });
  const discount = fc.oneof(
    fc.record({
      type: fc.constant('PERCENT' as const),
      percentBps: bps,
      maxDiscountMinor: fc.option(fc.integer({ min: 0, max: 10_000_000 }), { nil: null }),
    }),
    fc.record({ type: fc.constant('FLAT' as const), amountMinor: price }),
  );
  const fee = fc.oneof(
    fc.record({
      type: fc.constant('FLAT' as const),
      amountMinor: fc.integer({ min: 0, max: 50_000 }),
    }),
    fc.record({ type: fc.constant('PERCENT' as const), bps }),
  );
  const input = fc.record({
    prices: fc.array(price, { minLength: 1, maxLength: 10 }),
    taxRateBps: bps,
    fee,
    discount: fc.option(discount, { nil: undefined }),
    minOrderMinor: fc.option(fc.integer({ min: 0, max: 20_000_000 }), { nil: null }),
  });

  it('total = subtotal − discount + fee + tax, everything non-negative and integral', () => {
    fc.assert(
      fc.property(input, ({ prices, taxRateBps, fee, discount, minOrderMinor }) => {
        const result = calculatePrice(
          seats(...prices),
          context({ taxRateBps, convenienceFee: fee }),
          discount && { code: 'PROP', rules: coupon({ discount, minOrderMinor }) },
        );
        const parts = [
          result.subtotalMinor,
          result.discountMinor,
          result.feeMinor,
          result.taxMinor,
          result.totalMinor,
        ];
        for (const part of parts) {
          expect(Number.isSafeInteger(part)).toBe(true);
          expect(part).toBeGreaterThanOrEqual(0);
        }
        expect(result.totalMinor).toBe(
          result.subtotalMinor - result.discountMinor + result.feeMinor + result.taxMinor,
        );
        expect(result.subtotalMinor).toBe(prices.reduce((a, b) => a + b, 0));
        expect(result.discountMinor).toBeLessThanOrEqual(result.subtotalMinor);
        // Line discount shares add up and never exceed the seat price.
        expect(result.lines.reduce((s, l) => s + l.discountMinor, 0)).toBe(result.discountMinor);
        for (const line of result.lines) {
          expect(line.discountMinor).toBeLessThanOrEqual(line.priceMinor);
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('tax is within half a minor unit of the exact rate', () => {
    fc.assert(
      fc.property(input, ({ prices, taxRateBps, fee, discount }) => {
        const result = calculatePrice(
          seats(...prices),
          context({ taxRateBps, convenienceFee: fee }),
          discount && { code: 'PROP', rules: coupon({ discount }) },
        );
        const base = result.subtotalMinor - result.discountMinor + result.feeMinor;
        const exact = (base * taxRateBps) / 10_000;
        expect(Math.abs(result.taxMinor - exact)).toBeLessThanOrEqual(0.5 + 1e-9);
      }),
      { numRuns: 500 },
    );
  });

  it('adding a seat never lowers the subtotal, and a discount never raises the total', () => {
    fc.assert(
      fc.property(input, price, ({ prices, taxRateBps, fee, discount }, extra) => {
        const ctx = context({ taxRateBps, convenienceFee: fee });
        const base = calculatePrice(seats(...prices), ctx);
        const more = calculatePrice(seats(...prices, extra), ctx);
        expect(more.subtotalMinor).toBeGreaterThanOrEqual(base.subtotalMinor);
        if (discount) {
          const withCoupon = calculatePrice(seats(...prices), ctx, {
            code: 'PROP',
            rules: coupon({ discount }),
          });
          expect(withCoupon.totalMinor).toBeLessThanOrEqual(base.totalMinor);
        }
      }),
      { numRuns: 500 },
    );
  });
});
