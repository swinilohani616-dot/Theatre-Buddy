import { createHash } from 'node:crypto';
import type { PaymentIntentResponse, PaymentStatusResponse } from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';
import {
  assertBookingOwner,
  findBooking,
  lockBooking,
} from '../../bookings/infrastructure/bookings.repo.js';
import { inReservationTransaction } from '../../reservations/index.js';
import { isOpenPaymentStatus } from '../domain/payment-status.js';
import {
  findPaymentByKey,
  insertPayment,
  latestPayment,
  paymentsOfBooking,
  setProviderPaymentId,
  type PaymentRow,
} from '../infrastructure/payments.repo.js';
import { PaymentProviderError } from '../providers/payment-provider.interface.js';
import { recordPaymentStatus, type PaymentDeps } from './record-payment-status.js';

export interface StartPaymentInput {
  bookingId: string;
  userId: string;
  /** The client's Idempotency-Key. */
  idempotencyKey: string;
  webBaseUrl: string;
}

/**
 * The key stored on the payment and sent to the provider: derived from the booking and the
 * client's key, so a retried request reuses the same row and the provider returns the same
 * payment instead of creating a second one.
 */
export const paymentIdempotencyKey = (bookingId: string, clientKey: string) =>
  createHash('sha256').update(`payment:${bookingId}:${clientKey}`).digest('hex');

const notPayable = (status: string) =>
  new DomainError('INVALID_STATE_TRANSITION', {
    detail:
      status === 'CONFIRMED'
        ? 'This booking is already paid.'
        : 'This booking can no longer be paid.',
    meta: { bookingStatus: status },
  });

/**
 * POST /bookings/{id}/payments (docs/07 §7.2): tx1 records the attempt, the provider call
 * happens outside any transaction, tx2 stores the provider's id. Earlier attempts that were
 * never submitted are cancelled at the provider so they cannot be paid later.
 */
export async function startPayment(
  deps: PaymentDeps,
  input: StartPaymentInput,
): Promise<{ status: number; body: PaymentIntentResponse }> {
  const key = paymentIdempotencyKey(input.bookingId, input.idempotencyKey);
  const { payment, deadline, contactEmail, stale } = await inReservationTransaction(
    deps.pool,
    async (client) => {
      const booking = await lockBooking(client, input.bookingId);
      assertBookingOwner(booking, input.userId);
      const existing = await findPaymentByKey(client, key);
      if (booking.status !== 'PENDING_PAYMENT') throw notPayable(booking.status);
      if (booking.totalMinor === 0) throw notPayable('CONFIRMED');
      if (booking.deadlinePassed) {
        throw new DomainError('HOLD_EXPIRED', {
          detail: 'The time to pay for this booking has run out. Choose your seats again.',
          meta: { bookingId: booking.id },
        });
      }
      const attempts = await paymentsOfBooking(client, booking.id);
      if (existing) {
        return {
          payment: existing,
          deadline: booking.paymentDeadline,
          contactEmail: booking.contactEmail,
          stale: [] as PaymentRow[],
        };
      }
      if (attempts.some((p) => p.status === 'PROCESSING' || p.status === 'SUCCEEDED')) {
        throw new DomainError('INVALID_STATE_TRANSITION', {
          detail: 'A payment for this booking is already being processed.',
          meta: { bookingStatus: booking.status },
        });
      }
      const created = await insertPayment(client, {
        bookingId: booking.id,
        provider: deps.provider.name,
        amountMinor: booking.totalMinor,
        currency: booking.currency,
        idempotencyKey: key,
      });
      return {
        payment: created,
        deadline: booking.paymentDeadline,
        contactEmail: booking.contactEmail,
        stale: attempts.filter((p) => isOpenPaymentStatus(p.status) && p.providerPaymentId),
      };
    },
  );

  for (const old of stale) {
    try {
      await deps.provider.cancelPayment(old.providerPaymentId!);
      await recordPaymentStatus(deps, {
        provider: old.provider,
        paymentId: old.id,
        status: 'CANCELLED',
        at: new Date(),
      });
    } catch (error) {
      // Best effort: if it was paid meanwhile, the success arrives and is refunded as a duplicate.
      deps.logger?.warn({ err: error, paymentId: old.id }, 'Could not cancel an earlier attempt');
    }
  }

  let created;
  try {
    created = await deps.provider.createPayment({
      paymentId: payment.id,
      bookingId: input.bookingId,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      idempotencyKey: key,
      customer: { email: contactEmail },
      returnUrl: `${input.webBaseUrl}/bookings/${input.bookingId}/pending`,
      expiresAt: deadline,
    });
  } catch (error) {
    if (error instanceof PaymentProviderError && !error.retryable) {
      await deps.pool.query(
        `UPDATE payments SET status = 'FAILED', failure_code = 'provider_error',
                failure_message = 'The payment could not be started.'
         WHERE id = $1 AND status = 'CREATED' AND provider_payment_id IS NULL`,
        [payment.id],
      );
    }
    throw error;
  }
  await setProviderPaymentId(deps.pool, payment.id, created.providerPaymentId);
  return {
    status: 201,
    body: {
      paymentId: payment.id,
      provider: deps.provider.name,
      status: created.status,
      clientAction: created.clientAction,
      amount: { amountMinor: payment.amountMinor, currency: payment.currency },
    },
  };
}

async function statusResponse(
  deps: PaymentDeps,
  bookingId: string,
  userId: string,
): Promise<PaymentStatusResponse> {
  const booking = await findBooking(deps.pool, bookingId);
  assertBookingOwner(booking, userId);
  const payment = await latestPayment(deps.pool, bookingId);
  if (!payment) {
    throw new DomainError('NOT_FOUND', { detail: 'No payment has been started for this booking.' });
  }
  return {
    paymentId: payment.id,
    provider: payment.provider,
    status: payment.status,
    amount: { amountMinor: payment.amountMinor, currency: payment.currency },
    bookingStatus: booking.status,
    failureMessage: payment.status === 'FAILED' ? payment.failureMessage : null,
  };
}

/** GET /bookings/{id}/payments/latest: what the pending screen polls. */
export const latestPaymentStatus = (deps: PaymentDeps, bookingId: string, userId: string) =>
  statusResponse(deps, bookingId, userId);

/**
 * POST /bookings/{id}/payments/confirm-return: the browser came back from the provider. This
 * only asks the provider for the truth (`getPayment`) and records it like a webhook would; the
 * client's word alone never confirms a booking (docs/04 §9).
 */
export async function confirmReturn(
  deps: PaymentDeps,
  bookingId: string,
  userId: string,
): Promise<PaymentStatusResponse> {
  const booking = await findBooking(deps.pool, bookingId);
  assertBookingOwner(booking, userId);
  const payment = await latestPayment(deps.pool, bookingId);
  if (payment?.providerPaymentId && isOpenPaymentStatus(payment.status)) {
    try {
      const remote = await deps.provider.getPayment(payment.providerPaymentId);
      await recordPaymentStatus(deps, {
        provider: payment.provider,
        paymentId: payment.id,
        providerPaymentId: remote.providerPaymentId,
        status: remote.status,
        amountMinor: remote.amountMinor,
        currency: remote.currency,
        failure: remote.failure,
        at: new Date(),
      });
    } catch (error) {
      // The webhook or reconciliation will catch up; the client keeps polling.
      deps.logger?.warn({ err: error, paymentId: payment.id }, 'Return check failed');
    }
  }
  return statusResponse(deps, bookingId, userId);
}
