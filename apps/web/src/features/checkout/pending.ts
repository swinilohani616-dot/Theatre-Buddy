import type { PaymentStatusResponse } from '@theatre-buddy/contracts';

/** How often the pending page asks for the payment status, and for how long. */
export const PENDING_POLL_MS = 2_000;
export const PENDING_GIVE_UP_MS = 2 * 60_000;

export type PendingOutcome =
  | 'waiting'
  | 'confirmed'
  /** The attempt failed or was cancelled; the booking can still be paid before its deadline. */
  | 'failed'
  | 'expired'
  | 'cancelled'
  /** Paid, but the seats were gone (late payment) or the booking was cancelled: refunded. */
  | 'refunded';

/** What the pending page shows for a payment status (docs/07 §3.3, §7.4). */
export function pendingOutcome(status: PaymentStatusResponse): PendingOutcome {
  switch (status.bookingStatus) {
    case 'CONFIRMED':
      return 'confirmed';
    case 'REFUND_PENDING':
    case 'REFUNDED':
      return 'refunded';
    case 'EXPIRED':
    case 'FAILED':
      return 'expired';
    case 'CANCELLED':
      return 'cancelled';
    case 'PENDING_PAYMENT':
      return status.status === 'FAILED' || status.status === 'CANCELLED' ? 'failed' : 'waiting';
  }
}
