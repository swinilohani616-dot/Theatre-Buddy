import type { PaymentProviderName, PaymentStatus } from '@theatre-buddy/contracts';
import type pg from 'pg';
import type { LogSink } from '../../../platform/logging/log-sink.js';
import {
  confirmExpiredBooking,
  confirmPendingBooking,
  markLatePaymentSeatsGone,
  type ConfirmDeps,
} from '../../bookings/application/booking-transitions.js';
import {
  insertOutboxEvent,
  lockBooking,
  type BookingRow,
} from '../../bookings/infrastructure/bookings.repo.js';
import { inReservationTransaction, type TxClient } from '../../reservations/index.js';
import { shouldApplyPaymentStatus } from '../domain/payment-status.js';
import {
  insertRefund,
  lockPaymentFor,
  updatePaymentStatus,
  type PaymentRow,
} from '../infrastructure/payments.repo.js';
import type { PaymentProvider, RefundReason } from '../providers/payment-provider.interface.js';
import { submitRefund } from './refunds.js';

/** A payment status reported by the provider (webhook, return check or reconciliation). */
export interface PaymentObservation {
  provider: PaymentProviderName;
  paymentId?: string | null;
  providerPaymentId?: string | null;
  status: PaymentStatus;
  amountMinor?: number | null;
  currency?: string | null;
  failure?: { code: string; message: string } | null;
  /** Provider time of the observation; null when unknown. */
  at: Date | null;
}

export type PaymentOutcome =
  'UNKNOWN_PAYMENT' | 'IGNORED' | 'UPDATED' | 'CONFIRMED' | 'REFUND_REQUIRED';

export interface RecordResult {
  outcome: PaymentOutcome;
  paymentId: string | null;
  bookingId: string | null;
  /** Refunds recorded by this call; submitted to the provider after commit. */
  refundIds: string[];
}

export interface PaymentDeps extends ConfirmDeps {
  pool: pg.Pool;
  provider: PaymentProvider;
  logger?: LogSink;
}

/**
 * The money moved, but the booking cannot use it: record a full refund (docs/07 §8.3). The
 * refund itself is sent to the provider after the transaction commits.
 */
async function refundInstead(
  client: TxClient,
  payment: PaymentRow,
  booking: BookingRow,
  reason: RefundReason,
  refundIds: string[],
): Promise<void> {
  const id = await insertRefund(client, payment, reason, booking.id);
  if (id) {
    refundIds.push(id);
    await insertOutboxEvent(client, 'refund', id, 'refund.requested', {
      refundId: id,
      bookingId: booking.id,
      paymentId: payment.id,
      reason,
    });
  }
}

/**
 * The confirmation transaction (docs/07 §7.3) plus every other payment status change.
 * Idempotent and safe under duplicate and out-of-order delivery:
 *   - the payment row is locked first, so concurrent events for one payment run one at a time;
 *   - a status is applied only if it moves the payment forward (`shouldApplyPaymentStatus`),
 *     so a replayed success, or a stale failure after a success, changes nothing.
 * On success the booking is confirmed if its seats are still owned; otherwise (late payment
 * with the seats gone, a cancelled booking, or a second successful charge) the payment is
 * refunded automatically.
 */
async function recordInTransaction(
  client: TxClient,
  deps: ConfirmDeps & { logger?: LogSink | undefined },
  observation: PaymentObservation,
): Promise<RecordResult> {
  const payment = await lockPaymentFor(client, observation);
  if (!payment) {
    return { outcome: 'UNKNOWN_PAYMENT', paymentId: null, bookingId: null, refundIds: [] };
  }
  const base = { paymentId: payment.id, bookingId: payment.bookingId, refundIds: [] as string[] };
  if (
    !shouldApplyPaymentStatus(
      { status: payment.status, at: payment.statusAt },
      { status: observation.status, at: observation.at },
    )
  ) {
    return { ...base, outcome: 'IGNORED' };
  }
  await updatePaymentStatus(client, payment.id, {
    status: observation.status,
    at: observation.at,
    failure: observation.failure ?? null,
    providerPaymentId: observation.providerPaymentId ?? null,
  });
  await insertOutboxEvent(client, 'payment', payment.id, 'payment.status_changed', {
    paymentId: payment.id,
    bookingId: payment.bookingId,
    status: observation.status,
  });
  if (observation.status !== 'SUCCEEDED') return { ...base, outcome: 'UPDATED' };

  const booking = await lockBooking(client, payment.bookingId);
  if (!booking) throw new Error(`Payment ${payment.id} has no booking`);
  const refundIds: string[] = [];

  // Amount and currency must match what we asked for (and what the booking costs).
  const amountMatches =
    (observation.amountMinor === null ||
      observation.amountMinor === undefined ||
      observation.amountMinor === payment.amountMinor) &&
    (!observation.currency || observation.currency.toUpperCase() === payment.currency) &&
    payment.amountMinor === booking.totalMinor &&
    payment.currency === booking.currency;
  if (!amountMatches) {
    deps.logger?.error(
      { paymentId: payment.id, bookingId: booking.id, observation },
      'Payment amount does not match the booking: refunding for manual review',
    );
    await refundInstead(client, payment, booking, 'ADMIN', refundIds);
    return { ...base, outcome: 'REFUND_REQUIRED', refundIds };
  }

  switch (booking.status) {
    case 'PENDING_PAYMENT': {
      if (await confirmPendingBooking(client, deps, booking)) {
        return { ...base, outcome: 'CONFIRMED' };
      }
      await markLatePaymentSeatsGone(client, booking);
      await refundInstead(client, payment, booking, 'LATE_PAYMENT_NO_SEATS', refundIds);
      return { ...base, outcome: 'REFUND_REQUIRED', refundIds };
    }
    case 'EXPIRED': {
      if (await confirmExpiredBooking(client, deps, booking)) {
        return { ...base, outcome: 'CONFIRMED' };
      }
      await markLatePaymentSeatsGone(client, booking);
      await refundInstead(client, payment, booking, 'LATE_PAYMENT_NO_SEATS', refundIds);
      return { ...base, outcome: 'REFUND_REQUIRED', refundIds };
    }
    case 'CANCELLED':
      // The customer released the seats, then this attempt went through anyway.
      await refundInstead(client, payment, booking, 'CUSTOMER_CANCEL', refundIds);
      return { ...base, outcome: 'REFUND_REQUIRED', refundIds };
    default:
      // CONFIRMED, REFUND_PENDING, REFUNDED, FAILED: another payment already paid for it.
      deps.logger?.warn(
        { paymentId: payment.id, bookingId: booking.id, bookingStatus: booking.status },
        'Duplicate charge detected: refunding',
      );
      await refundInstead(client, payment, booking, 'DUPLICATE_PAYMENT', refundIds);
      return { ...base, outcome: 'REFUND_REQUIRED', refundIds };
  }
}

/**
 * Applies a provider observation in one transaction, then submits any refunds it recorded
 * (provider calls never happen inside a database transaction, docs/07 §1).
 */
export async function recordPaymentStatus(
  deps: PaymentDeps,
  observation: PaymentObservation,
): Promise<RecordResult> {
  const result = await inReservationTransaction(deps.pool, (client) =>
    recordInTransaction(client, deps, observation),
  );
  for (const refundId of result.refundIds) {
    await submitRefund(deps, refundId).catch((error: unknown) =>
      // The refund row stays PENDING; the refund job retries it.
      deps.logger?.warn({ err: error, refundId }, 'Refund submission failed; will retry'),
    );
  }
  return result;
}
