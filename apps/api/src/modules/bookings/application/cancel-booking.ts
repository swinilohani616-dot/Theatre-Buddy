import type { CancelBookingResponse } from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';
import { isOpenPaymentStatus } from '../../payments/domain/payment-status.js';
import {
  recordPaymentStatus,
  type PaymentDeps,
} from '../../payments/application/record-payment-status.js';
import { submitRefund } from '../../payments/application/refunds.js';
import { insertRefund, paymentsOfBooking } from '../../payments/infrastructure/payments.repo.js';
import {
  abandonIdempotent,
  beginIdempotent,
  completeIdempotent,
  inReservationTransaction,
  ownerKeyOf,
  requestHash,
} from '../../reservations/index.js';
import { cancellationInfo } from '../domain/cancellation-policy.js';
import { assertBookingOwner, findBooking, lockBooking } from '../infrastructure/bookings.repo.js';
import {
  cancelConfirmedBooking,
  cancelPendingBooking,
  markBookingRefunded,
} from './booking-transitions.js';

export interface CancelResult {
  status: number;
  body: CancelBookingResponse;
  replayed: boolean;
}

/**
 * POST /bookings/{id}/cancel (docs/04 §8, docs/07 §7.4) under the cancellation policy:
 * - unpaid (PENDING_PAYMENT): open attempts are cancelled at the provider first (outside any
 *   transaction), then the booking is CANCELLED and its seats released;
 * - CONFIRMED, before the cut-off: seats back on sale, tickets void, a full refund recorded
 *   (REFUND_PENDING) and sent to the provider after commit. A free booking is REFUNDED at once.
 */
export async function cancelBooking(
  deps: PaymentDeps,
  input: { bookingId: string; userId: string; idempotencyKey: string },
): Promise<CancelResult> {
  const ownerKey = ownerKeyOf(input.userId);
  const hash = requestHash({ op: 'cancel-booking', bookingId: input.bookingId });
  const preview = await findBooking(deps.pool, input.bookingId);
  assertBookingOwner(preview, input.userId);

  const begun = await beginIdempotent(deps.pool, ownerKey, input.idempotencyKey, hash);
  if (begun.kind === 'replay') {
    return { status: begun.status, body: begun.body as CancelBookingResponse, replayed: true };
  }

  try {
    if (preview.status === 'PENDING_PAYMENT') await cancelOpenAttempts(deps, preview.id);

    const { status, body, refundId } = await inReservationTransaction(deps.pool, async (client) => {
      const booking = await lockBooking(client, input.bookingId);
      assertBookingOwner(booking, input.userId);
      const { rows } = await client.query<{ starts_at: Date; now: Date }>(
        `SELECT s.starts_at, now() AS now FROM shows s WHERE s.id = $1`,
        [booking.showId],
      );
      const attempts = await paymentsOfBooking(client, booking.id);
      const info = cancellationInfo({
        status: booking.status,
        total: { amountMinor: booking.totalMinor, currency: booking.currency },
        showStartsAt: rows[0]!.starts_at,
        now: rows[0]!.now,
        paymentInProgress: attempts.some((p) => p.status === 'PROCESSING'),
      });
      if (!info.allowed) {
        throw info.blockedReason === 'WINDOW_CLOSED'
          ? new DomainError('CANCELLATION_WINDOW_CLOSED', {
              detail: 'Bookings can be cancelled until 2 hours before the show starts.',
              meta: { deadline: info.deadline },
            })
          : new DomainError('INVALID_STATE_TRANSITION', {
              detail:
                info.blockedReason === 'PAYMENT_IN_PROGRESS'
                  ? 'A payment is being processed. Try again in a minute.'
                  : 'This booking cannot be cancelled.',
              meta: { bookingStatus: booking.status, reason: info.blockedReason },
            });
      }

      let result: { status: number; body: CancelBookingResponse; refundId?: string };
      if (booking.status === 'PENDING_PAYMENT') {
        const cancelled = await cancelPendingBooking(client, booking);
        result = { status: 200, body: { status: cancelled.status, refund: null } };
      } else {
        let current = await cancelConfirmedBooking(client, booking);
        const paid = attempts.find((p) => p.status === 'SUCCEEDED');
        let refundId: string | undefined;
        if (current.totalMinor > 0 && paid) {
          // No payment lock: the refund only needs the payment's amount, and taking it after
          // the booking lock would invert the payment → booking lock order.
          refundId = await insertRefund(client, paid, 'CUSTOMER_CANCEL', current.id);
        } else {
          current = await markBookingRefunded(client, current);
        }
        result = {
          status: current.status === 'REFUND_PENDING' ? 202 : 200,
          body: {
            status: current.status,
            refund: info.refund,
          },
          ...(refundId && { refundId }),
        };
      }
      await completeIdempotent(client, ownerKey, input.idempotencyKey, result.status, result.body);
      return result;
    });

    if (refundId) {
      await submitRefund(deps, refundId).catch((error: unknown) =>
        deps.logger?.warn({ err: error, refundId }, 'Refund submission failed; will retry'),
      );
    }
    return { status, body, replayed: false };
  } catch (error) {
    await abandonIdempotent(deps.pool, ownerKey, input.idempotencyKey).catch(() => undefined);
    throw error;
  }
}

/** Cancels attempts the provider could still complete (best effort; docs/07 §7.4). */
async function cancelOpenAttempts(deps: PaymentDeps, bookingId: string): Promise<void> {
  const open = (await paymentsOfBooking(deps.pool, bookingId)).filter(
    (p) => isOpenPaymentStatus(p.status) && p.status !== 'PROCESSING' && p.providerPaymentId,
  );
  for (const payment of open) {
    try {
      await deps.provider.cancelPayment(payment.providerPaymentId!);
      await recordPaymentStatus(deps, {
        provider: payment.provider,
        paymentId: payment.id,
        status: 'CANCELLED',
        at: new Date(),
      });
    } catch (error) {
      // If it succeeded meanwhile, the success is recorded and refunded (booking CANCELLED).
      deps.logger?.warn({ err: error, paymentId: payment.id }, 'Could not cancel attempt');
    }
  }
}
