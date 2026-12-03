import { describe, expect, it } from 'vitest';
import { isOpenPaymentStatus, shouldApplyPaymentStatus } from './payment-status.js';

const t = (s: number) => new Date(1_800_000_000_000 + s * 1000);

describe('payment status precedence (duplicate and out-of-order events)', () => {
  it('never moves a payment backwards', () => {
    const paid = { status: 'SUCCEEDED' as const, at: t(10) };
    for (const status of [
      'CREATED',
      'REQUIRES_ACTION',
      'PROCESSING',
      'FAILED',
      'CANCELLED',
    ] as const) {
      expect(shouldApplyPaymentStatus(paid, { status, at: t(20) })).toBe(false);
    }
    expect(shouldApplyPaymentStatus(paid, { status: 'SUCCEEDED', at: t(20) })).toBe(false);
    expect(shouldApplyPaymentStatus(paid, { status: 'REFUNDED', at: t(5) })).toBe(true);
    expect(
      shouldApplyPaymentStatus(
        { status: 'REFUNDED', at: null },
        { status: 'PARTIALLY_REFUNDED', at: t(30) },
      ),
    ).toBe(false);
  });

  it('records a success even for an attempt we cancelled or saw fail', () => {
    for (const status of ['CANCELLED', 'FAILED', 'CREATED'] as const) {
      expect(
        shouldApplyPaymentStatus({ status, at: t(50) }, { status: 'SUCCEEDED', at: t(1) }),
      ).toBe(true);
    }
  });

  it('orders open states by provider time; unknown times never override', () => {
    const failed = { status: 'FAILED' as const, at: t(10) };
    expect(shouldApplyPaymentStatus(failed, { status: 'PROCESSING', at: t(11) })).toBe(true);
    expect(shouldApplyPaymentStatus(failed, { status: 'PROCESSING', at: t(9) })).toBe(false);
    expect(shouldApplyPaymentStatus(failed, { status: 'PROCESSING', at: null })).toBe(false);
    expect(
      shouldApplyPaymentStatus({ status: 'CREATED', at: null }, { status: 'FAILED', at: null }),
    ).toBe(true);
  });

  it('knows which attempts are still open', () => {
    expect(
      ['CREATED', 'REQUIRES_ACTION', 'PROCESSING'].every((s) => isOpenPaymentStatus(s as never)),
    ).toBe(true);
    expect(isOpenPaymentStatus('FAILED')).toBe(false);
  });
});
