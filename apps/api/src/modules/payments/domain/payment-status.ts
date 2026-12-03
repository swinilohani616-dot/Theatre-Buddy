import type { PaymentStatus } from '@theatre-buddy/contracts';

/**
 * How far along a payment is. Provider events can arrive late, twice or out of order
 * (docs/08 §4.5), so a status is applied only if it does not move the payment backwards:
 *
 *   0 CREATED
 *   1 REQUIRES_ACTION, PROCESSING, FAILED, CANCELLED   (open or retryable states)
 *   2 SUCCEEDED                                        (money taken)
 *   3 PARTIALLY_REFUNDED
 *   4 REFUNDED
 *
 * Within rank 1 the provider's event time decides (a decline followed by a retry that is now
 * processing is legitimate). CANCELLED and FAILED are not final for this purpose: a provider
 * may still report success for an attempt we gave up on, and money that moved must be
 * recorded (then refunded if it is not needed).
 */
const RANK: Record<PaymentStatus, number> = {
  CREATED: 0,
  REQUIRES_ACTION: 1,
  PROCESSING: 1,
  FAILED: 1,
  CANCELLED: 1,
  SUCCEEDED: 2,
  PARTIALLY_REFUNDED: 3,
  REFUNDED: 4,
};

export interface StatusObservation {
  status: PaymentStatus;
  /** Provider time of the observation; null when unknown (e.g. our own update). */
  at: Date | null;
}

/** True when `incoming` should replace `current`. Same status → false (nothing to do). */
export function shouldApplyPaymentStatus(
  current: StatusObservation,
  incoming: StatusObservation,
): boolean {
  if (incoming.status === current.status) return false;
  const from = RANK[current.status];
  const to = RANK[incoming.status];
  if (to !== from) return to > from;
  // Same rank (open states): the newer observation wins; unknown times do not override.
  if (!incoming.at) return false;
  return !current.at || incoming.at.getTime() >= current.at.getTime();
}

/** Attempts the provider may still complete; reconciliation asks the provider about these. */
export const OPEN_PAYMENT_STATUSES: readonly PaymentStatus[] = [
  'CREATED',
  'REQUIRES_ACTION',
  'PROCESSING',
];

export const isOpenPaymentStatus = (status: PaymentStatus) =>
  OPEN_PAYMENT_STATUSES.includes(status);
