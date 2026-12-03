import {
  CANCELLATION_CUTOFF_MINUTES,
  type BookingStatus,
  type CancellationInfo,
  type Money,
} from '@theatre-buddy/contracts';

export interface CancellationFacts {
  status: BookingStatus;
  total: Money;
  showStartsAt: Date;
  now: Date;
  /** A payment attempt is PROCESSING at the provider: cancelling now could race a charge. */
  paymentInProgress: boolean;
}

/**
 * The customer cancellation policy (docs/04 §8), as a pure function:
 * - PENDING_PAYMENT: always cancellable (the seats are released, nothing was paid), except
 *   while a payment is being processed.
 * - CONFIRMED: cancellable for a full refund until CANCELLATION_CUTOFF_MINUTES before the show
 *   starts (`now < startsAt − cutoff`); after that, WINDOW_CLOSED.
 * - Everything else: NOT_CANCELLABLE.
 */
export function cancellationInfo(facts: CancellationFacts): CancellationInfo {
  if (facts.status === 'PENDING_PAYMENT') {
    return facts.paymentInProgress
      ? { allowed: false, blockedReason: 'PAYMENT_IN_PROGRESS', deadline: null, refund: null }
      : { allowed: true, blockedReason: null, deadline: null, refund: null };
  }
  if (facts.status !== 'CONFIRMED') {
    return { allowed: false, blockedReason: 'NOT_CANCELLABLE', deadline: null, refund: null };
  }
  const deadline = new Date(facts.showStartsAt.getTime() - CANCELLATION_CUTOFF_MINUTES * 60_000);
  const open = facts.now.getTime() < deadline.getTime();
  return {
    allowed: open,
    blockedReason: open ? null : 'WINDOW_CLOSED',
    deadline: deadline.toISOString(),
    refund: facts.total.amountMinor > 0 ? facts.total : null,
  };
}
