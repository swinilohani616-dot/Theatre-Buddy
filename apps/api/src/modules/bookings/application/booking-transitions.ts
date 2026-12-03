import { DomainError } from '../../../platform/http/domain-error.js';
import { enqueueBookingConfirmationEmail } from '../../notifications/application/enqueue.js';
import {
  convertHoldToBooking,
  rebookSeatsForLatePayment,
  releaseBookedSeats,
  releaseHoldForBooking,
  type TxClient,
} from '../../reservations/index.js';
import { issueTicketsInTx, voidTicketsInTx } from '../../ticketing/application/issue-tickets.js';
import {
  bookingSeatRows,
  publishBookingStatus,
  seatsActiveElsewhere,
  setBookingSeatsStatus,
  transitionBooking,
  type BookingRow,
} from '../infrastructure/bookings.repo.js';
import { setCouponRedemption } from '../infrastructure/pricing.repo.js';

/**
 * Booking state changes that move seats, coupons and tickets with them. Each runs inside the
 * caller's transaction, with the booking row already locked by the caller, and always goes
 * through the state machine (`transitionBooking`). Seat changes go through the reservations
 * facade only.
 */

export interface ConfirmDeps {
  /** Key id of the current ticket signing key (stored on each ticket). */
  signingKeyId: string;
}

/** What follows confirmation in the same transaction: coupon, tickets, email, outbox. */
async function finishConfirmation(
  client: TxClient,
  deps: ConfirmDeps,
  booking: BookingRow,
): Promise<BookingRow> {
  await setCouponRedemption(client, booking.id, 'REDEEMED');
  await issueTicketsInTx(client, {
    bookingId: booking.id,
    showId: booking.showId,
    signingKeyId: deps.signingKeyId,
  });
  await enqueueBookingConfirmationEmail(client, booking.id);
  await publishBookingStatus(client, booking, 'booking.confirmed');
  return booking;
}

/**
 * PENDING_PAYMENT → CONFIRMED (docs/07 §7.3): the hold's seats become BOOKED. Returns null,
 * changing nothing, when the hold no longer owns every seat (the caller then takes the
 * late-payment path).
 */
export async function confirmPendingBooking(
  client: TxClient,
  deps: ConfirmDeps,
  booking: BookingRow,
): Promise<BookingRow | null> {
  try {
    await convertHoldToBooking(client, { holdId: booking.holdId, bookingId: booking.id });
  } catch (error) {
    // convertHoldToBooking checks before it writes, so the transaction is still clean.
    if (error instanceof DomainError && error.code === 'HOLD_EXPIRED') return null;
    throw error;
  }
  const confirmed = await transitionBooking(client, booking, 'PAYMENT_SUCCEEDED');
  return finishConfirmation(client, deps, confirmed);
}

/**
 * Late payment for an EXPIRED booking (docs/07 §8.3): re-book the same seats if every one is
 * still free, then EXPIRED → CONFIRMED. Returns null, changing nothing, if any seat is gone.
 */
export async function confirmExpiredBooking(
  client: TxClient,
  deps: ConfirmDeps,
  booking: BookingRow,
): Promise<BookingRow | null> {
  const seats = await bookingSeatRows(client, booking.id);
  const seatIds = seats.map((s) => s.seatId);
  // The partial unique index would reject seats another booking lists as ACTIVE (for example
  // a booking whose hold lapsed but whose expiry has not run yet): treat them as gone.
  if ((await seatsActiveElsewhere(client, booking, seatIds)) > 0) return null;
  const rebooked = await rebookSeatsForLatePayment(client, {
    showId: booking.showId,
    seatIds,
    bookingId: booking.id,
  });
  if (!rebooked) return null;
  await setBookingSeatsStatus(client, booking.id, 'ACTIVE');
  const confirmed = await transitionBooking(client, booking, 'LATE_PAYMENT_SEATS_REACQUIRED');
  return finishConfirmation(client, deps, confirmed);
}

/** Frees whatever the booking still holds and releases its seats and coupon. */
async function releaseUnpaid(
  client: TxClient,
  booking: BookingRow,
  reason: 'USER' | 'EXPIRED',
): Promise<void> {
  await releaseHoldForBooking(client, { holdId: booking.holdId, reason });
  await setBookingSeatsStatus(client, booking.id, 'RELEASED');
  await setCouponRedemption(client, booking.id, 'RELEASED');
}

/** PENDING_PAYMENT → EXPIRED: deadline + grace passed and the provider confirms unpaid (§8.2). */
export async function expirePendingBooking(
  client: TxClient,
  booking: BookingRow,
): Promise<BookingRow> {
  await releaseUnpaid(client, booking, 'EXPIRED');
  const expired = await transitionBooking(client, booking, 'PAYMENT_DEADLINE_PASSED');
  await publishBookingStatus(client, expired, 'booking.expired');
  return expired;
}

/** PENDING_PAYMENT → CANCELLED: the customer released the seats before paying (§7.4). */
export async function cancelPendingBooking(
  client: TxClient,
  booking: BookingRow,
): Promise<BookingRow> {
  await releaseUnpaid(client, booking, 'USER');
  const cancelled = await transitionBooking(client, booking, 'CUSTOMER_CANCELLED_UNPAID');
  await publishBookingStatus(client, cancelled, 'booking.cancelled');
  return cancelled;
}

/**
 * Payment succeeded but the seats are gone (§8.3): the booking ends in REFUND_PENDING. A
 * booking still PENDING_PAYMENT passes through EXPIRED first, as the state machine requires.
 */
export async function markLatePaymentSeatsGone(
  client: TxClient,
  booking: BookingRow,
): Promise<BookingRow> {
  let current = booking;
  if (current.status === 'PENDING_PAYMENT') current = await expirePendingBooking(client, current);
  const pending = await transitionBooking(client, current, 'LATE_PAYMENT_SEATS_GONE');
  await publishBookingStatus(client, pending, 'booking.refund_pending');
  return pending;
}

/**
 * CONFIRMED → REFUND_PENDING (policy checked by the caller): seats back on sale, tickets
 * void, coupon released. By the customer by default; Phase 8B adds the show's cancellation
 * (SHOW_CANCELLED) and an admin refund (ADMIN_REFUNDED), which do exactly the same.
 */
export async function cancelConfirmedBooking(
  client: TxClient,
  booking: BookingRow,
  event: 'CUSTOMER_CANCELLED' | 'SHOW_CANCELLED' | 'ADMIN_REFUNDED' = 'CUSTOMER_CANCELLED',
): Promise<BookingRow> {
  await releaseBookedSeats(client, { showId: booking.showId, bookingId: booking.id });
  await setBookingSeatsStatus(client, booking.id, 'RELEASED');
  await voidTicketsInTx(client, booking.id);
  await setCouponRedemption(client, booking.id, 'RELEASED');
  const pending = await transitionBooking(client, booking, event);
  await publishBookingStatus(client, pending, 'booking.refund_pending');
  return pending;
}

/** REFUND_PENDING → REFUNDED once the money is back with the customer. */
export async function markBookingRefunded(
  client: TxClient,
  booking: BookingRow,
): Promise<BookingRow> {
  const refunded = await transitionBooking(client, booking, 'REFUND_SUCCEEDED');
  await publishBookingStatus(client, refunded, 'booking.refunded');
  return refunded;
}
