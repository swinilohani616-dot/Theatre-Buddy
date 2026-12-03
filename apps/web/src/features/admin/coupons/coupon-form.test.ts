import { describe, expect, it } from 'vitest';
import {
  couponToForm,
  describeDiscount,
  EMPTY_COUPON_FORM,
  formToRequest,
  fromMinor,
  toMinor,
  type CouponFormValues,
} from './coupon-form';

const form = (over: Partial<CouponFormValues>): CouponFormValues => ({
  ...EMPTY_COUPON_FORM,
  code: 'weekend20',
  percent: '20',
  ...over,
});

describe('coupon form', () => {
  it('converts rupees and percent to the API units', () => {
    expect(toMinor('150')).toBe(15000);
    expect(toMinor('150.5')).toBe(15050);
    expect(toMinor('0.05')).toBe(5);
    expect(toMinor('1.234')).toBeNaN();
    expect(toMinor('-1')).toBeNaN();
    expect(fromMinor(15050)).toBe('150.50');
    expect(fromMinor(15000)).toBe('150');

    const result = formToRequest(form({ percent: '12.5', cap: '150', minOrder: '500' }));
    expect(result).toEqual({
      ok: true,
      request: expect.objectContaining({
        code: 'WEEKEND20',
        discount: { type: 'PERCENT', percentBps: 1250, maxDiscountMinor: 15000 },
        minOrderMinor: 50000,
        status: 'ACTIVE',
        venueId: null,
      }),
    });
  });

  it('builds flat coupons with limits and a window', () => {
    const result = formToRequest(
      form({
        type: 'FLAT',
        amount: '100',
        usageLimitTotal: '500',
        usageLimitPerUser: '1',
        validFrom: '2026-12-10T00:00',
        validUntil: '2026-12-31T23:59',
      }),
    );
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.request.discount).toEqual({ type: 'FLAT', amountMinor: 10000 });
    expect(result.request.usageLimitTotal).toBe(500);
    expect(new Date(result.request.validFrom!).getTime()).toBe(
      new Date('2026-12-10T00:00').getTime(),
    );
  });

  it('reports the same problems the API would, on the right fields', () => {
    const errors = (over: Partial<CouponFormValues>) => {
      const result = formToRequest(form(over));
      return result.ok ? {} : result.errors;
    };
    expect(errors({ percent: '0' })).toHaveProperty('percent');
    expect(errors({ percent: '100.5' })).toHaveProperty('percent');
    expect(errors({ percent: '12.345' })).toHaveProperty('percent');
    expect(errors({ cap: '0' })).toHaveProperty('cap');
    expect(errors({ type: 'FLAT', amount: '' })).toHaveProperty('amount');
    expect(errors({ minOrder: 'abc' })).toHaveProperty('minOrder');
    expect(errors({ usageLimitTotal: '0' })).toHaveProperty('usageLimitTotal');
    expect(errors({ usageLimitPerUser: '1.5' })).toHaveProperty('usageLimitPerUser');
    expect(errors({ code: 'a b' })).toHaveProperty('code');
    expect(
      errors({ validFrom: '2026-12-10T00:00', validUntil: '2026-12-09T00:00' }),
    ).toHaveProperty('validUntil');
  });

  it('round-trips an existing coupon into the form', () => {
    const values = couponToForm({
      id: 'c1',
      code: 'WELCOME10',
      description: null,
      discount: { type: 'PERCENT', percentBps: 1000, maxDiscountMinor: 15000 },
      minOrderMinor: null,
      validFrom: null,
      validUntil: null,
      usageLimitTotal: null,
      usageLimitPerUser: 1,
      venue: null,
      event: null,
      status: 'ACTIVE',
      usage: { reserved: 0, redeemed: 0, released: 0 },
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    expect(values).toMatchObject({ percent: '10', cap: '150', usageLimitPerUser: '1' });
    const back = formToRequest(values);
    expect(back.ok && back.request.discount).toEqual({
      type: 'PERCENT',
      percentBps: 1000,
      maxDiscountMinor: 15000,
    });
  });

  it('describes discounts', () => {
    expect(describeDiscount({ type: 'FLAT', amountMinor: 10000 })).toBe('₹100.00 off');
    expect(describeDiscount({ type: 'PERCENT', percentBps: 1000, maxDiscountMinor: null })).toBe(
      '10% off',
    );
    expect(describeDiscount({ type: 'PERCENT', percentBps: 1250, maxDiscountMinor: 15000 })).toBe(
      '12.5% off, up to ₹150.00',
    );
  });
});
