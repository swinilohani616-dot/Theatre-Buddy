import { describe, expect, it } from 'vitest';
import { cancellationInfo } from './cancellation-policy.js';

const startsAt = new Date('2026-12-20T14:30:00Z');
const inr = (amountMinor: number) => ({ amountMinor, currency: 'INR' });
const base = { total: inr(41000), showStartsAt: startsAt, paymentInProgress: false };

describe('cancellation policy', () => {
  it('always lets an unpaid booking be cancelled, unless a payment is processing', () => {
    const now = new Date('2026-12-20T14:29:00Z');
    expect(cancellationInfo({ ...base, status: 'PENDING_PAYMENT', now })).toEqual({
      allowed: true,
      blockedReason: null,
      deadline: null,
      refund: null,
    });
    expect(
      cancellationInfo({ ...base, status: 'PENDING_PAYMENT', now, paymentInProgress: true }),
    ).toMatchObject({ allowed: false, blockedReason: 'PAYMENT_IN_PROGRESS' });
  });

  it('refunds a confirmed booking in full until two hours before the show', () => {
    const open = cancellationInfo({
      ...base,
      status: 'CONFIRMED',
      now: new Date('2026-12-20T12:29:59Z'),
    });
    expect(open).toEqual({
      allowed: true,
      blockedReason: null,
      deadline: '2026-12-20T12:30:00.000Z',
      refund: inr(41000),
    });
    const closed = cancellationInfo({
      ...base,
      status: 'CONFIRMED',
      now: new Date('2026-12-20T12:30:00Z'),
    });
    expect(closed).toMatchObject({ allowed: false, blockedReason: 'WINDOW_CLOSED' });
  });

  it('has nothing to refund for a free booking', () => {
    const info = cancellationInfo({
      ...base,
      total: inr(0),
      status: 'CONFIRMED',
      now: new Date('2026-12-19T00:00:00Z'),
    });
    expect(info).toMatchObject({ allowed: true, refund: null });
  });

  it.each(['EXPIRED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED', 'FAILED'] as const)(
    'does not cancel a %s booking',
    (status) => {
      expect(cancellationInfo({ ...base, status, now: new Date(0) })).toEqual({
        allowed: false,
        blockedReason: 'NOT_CANCELLABLE',
        deadline: null,
        refund: null,
      });
    },
  );
});
