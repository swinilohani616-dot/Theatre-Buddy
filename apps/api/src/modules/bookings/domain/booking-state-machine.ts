/**
 * Booking state machine (docs/07 §3.3) as a pure transition table `(from, event) → to`.
 *
 * Callers apply a transition with an optimistic check
 * (`UPDATE bookings SET status = $to, version = version + 1 WHERE id = $id AND status = $from
 * AND version = $v`). Zero rows updated means someone else moved the booking first: re-read
 * and decide (usually a no-op).
 */
import { BOOKING_STATUSES, type BookingStatus } from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';

export { BOOKING_STATUSES, type BookingStatus };

export const BOOKING_EVENTS = [
  /** A payment attempt failed or was abandoned; retry allowed before the deadline. */
  'PAYMENT_FAILED',
  /** payment.succeeded while this booking's hold still owns the seats. */
  'PAYMENT_SUCCEEDED',
  /** Deadline + grace passed and the provider confirms the booking is unpaid. */
  'PAYMENT_DEADLINE_PASSED',
  /** The customer released the seats before paying. */
  'CUSTOMER_CANCELLED_UNPAID',
  /** Late payment.succeeded and the same seats were re-acquired (docs/07 §8.3). */
  'LATE_PAYMENT_SEATS_REACQUIRED',
  /** Late payment.succeeded but the seats were sold to someone else: refund. */
  'LATE_PAYMENT_SEATS_GONE',
  /** The customer cancels a confirmed booking (policy-checked by the caller). */
  'CUSTOMER_CANCELLED',
  /** The show was cancelled by the theatre. */
  'SHOW_CANCELLED',
  /** An admin refunds a confirmed booking (Phase 8B, docs/04 §11). */
  'ADMIN_REFUNDED',
  /** refund.succeeded from the provider. */
  'REFUND_SUCCEEDED',
] as const;
export type BookingEvent = (typeof BOOKING_EVENTS)[number];

type TransitionTable = {
  readonly [S in BookingStatus]: Partial<Readonly<Record<BookingEvent, BookingStatus>>>;
};

/** The only allowed transitions. Anything not listed is INVALID_STATE_TRANSITION. */
export const BOOKING_TRANSITIONS: TransitionTable = {
  PENDING_PAYMENT: {
    PAYMENT_FAILED: 'PENDING_PAYMENT',
    PAYMENT_SUCCEEDED: 'CONFIRMED',
    PAYMENT_DEADLINE_PASSED: 'EXPIRED',
    CUSTOMER_CANCELLED_UNPAID: 'CANCELLED',
  },
  EXPIRED: {
    LATE_PAYMENT_SEATS_REACQUIRED: 'CONFIRMED',
    LATE_PAYMENT_SEATS_GONE: 'REFUND_PENDING',
  },
  CONFIRMED: {
    CUSTOMER_CANCELLED: 'REFUND_PENDING',
    SHOW_CANCELLED: 'REFUND_PENDING',
    ADMIN_REFUNDED: 'REFUND_PENDING',
  },
  REFUND_PENDING: {
    REFUND_SUCCEEDED: 'REFUNDED',
  },
  REFUNDED: {},
  CANCELLED: {},
  // In the docs/03 enum, but docs/07 §3.3 never enters it: failed attempts keep the booking
  // PENDING_PAYMENT so the customer can retry. Kept terminal for forward compatibility.
  FAILED: {},
};

export type TransitionResult =
  | { ok: true; from: BookingStatus; event: BookingEvent; to: BookingStatus }
  | { ok: false; from: BookingStatus; event: BookingEvent; error: 'INVALID_STATE_TRANSITION' };

export function transitionBooking(from: BookingStatus, event: BookingEvent): TransitionResult {
  const to = BOOKING_TRANSITIONS[from][event];
  return to
    ? { ok: true, from, event, to }
    : { ok: false, from, event, error: 'INVALID_STATE_TRANSITION' };
}

/** Like transitionBooking, but throws `409 INVALID_STATE_TRANSITION` for forbidden moves. */
export function nextBookingStatus(from: BookingStatus, event: BookingEvent): BookingStatus {
  const result = transitionBooking(from, event);
  if (!result.ok) {
    throw new DomainError('INVALID_STATE_TRANSITION', {
      detail: `A booking that is ${from} cannot handle ${event}.`,
      meta: { from, event },
    });
  }
  return result.to;
}

export function allowedBookingEvents(from: BookingStatus): BookingEvent[] {
  return BOOKING_EVENTS.filter((event) => BOOKING_TRANSITIONS[from][event] !== undefined);
}

/** No event can move the booking any further. CONFIRMED is not terminal (it can be refunded). */
export function isTerminalBookingStatus(status: BookingStatus): boolean {
  return allowedBookingEvents(status).length === 0;
}
