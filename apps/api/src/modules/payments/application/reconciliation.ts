import { expirePendingBooking } from '../../bookings/application/booking-transitions.js';
import {
  PROCESSING_PATIENCE_SECONDS,
  WEBHOOK_GRACE_SECONDS,
} from '../../bookings/domain/checkout-timing.js';
import { lockBooking } from '../../bookings/infrastructure/bookings.repo.js';
import { inReservationTransaction } from '../../reservations/index.js';
import { isOpenPaymentStatus } from '../domain/payment-status.js';
import {
  findPayment,
  paymentsOfBooking,
  type PaymentRow,
} from '../infrastructure/payments.repo.js';
import { PaymentProviderError } from '../providers/payment-provider.interface.js';
import { recordPaymentStatus, type PaymentDeps } from './record-payment-status.js';
import { applyRefundResult } from './refunds.js';

/**
 * Asks the provider for one attempt's real status and records it (like a webhook would).
 * Returns the status, or null when the provider could not answer (retry later).
 * A payment the provider does not know (`resource_missing`) was never paid: it is CANCELLED.
 */
export async function reconcilePayment(
  deps: PaymentDeps,
  payment: PaymentRow,
): Promise<PaymentRow['status'] | null> {
  if (!payment.providerPaymentId) return payment.status;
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
    return remote.status;
  } catch (error) {
    if (error instanceof PaymentProviderError && error.providerCode === 'resource_missing') {
      deps.logger?.warn({ paymentId: payment.id }, 'Provider has no record of this payment');
      await recordPaymentStatus(deps, {
        provider: payment.provider,
        paymentId: payment.id,
        status: 'CANCELLED',
        at: new Date(),
      });
      return 'CANCELLED';
    }
    deps.logger?.warn({ err: error, paymentId: payment.id }, 'Reconciliation call failed');
    return null;
  }
}

export interface ExpiryResult {
  expired: number;
  confirmed: number;
  skipped: number;
}

/**
 * Booking expiry (docs/07 §8.2), every 30 s on the leader. For each PENDING_PAYMENT booking
 * whose deadline + grace has passed:
 *   1. reconcile first: ask the provider about every open attempt; a success confirms the
 *      booking (or refunds it) instead of expiring it;
 *   2. a payment still PROCESSING keeps the booking for up to PROCESSING_PATIENCE_SECONDS,
 *      then the booking expires anyway (it cannot be cancelled at the provider);
 *   3. otherwise cancel the open attempts at the provider (outside any transaction) and, in
 *      one transaction, expire the booking: seats, hold, coupon and booking seats released.
 * If an attempt cannot be cancelled (the customer paid at that moment), the booking is left
 * for the next run, when the success is recorded.
 */
export async function expireOverdueBookings(deps: PaymentDeps, limit = 50): Promise<ExpiryResult> {
  const { rows } = await deps.pool.query<{ id: string; patience_over: boolean }>(
    `SELECT id,
            payment_deadline + make_interval(secs => $2) <= now() AS patience_over
     FROM bookings
     WHERE status = 'PENDING_PAYMENT'
       AND payment_deadline + make_interval(secs => $1) <= now()
     ORDER BY payment_deadline
     LIMIT $3`,
    [WEBHOOK_GRACE_SECONDS, WEBHOOK_GRACE_SECONDS + PROCESSING_PATIENCE_SECONDS, limit],
  );
  const result: ExpiryResult = { expired: 0, confirmed: 0, skipped: 0 };

  for (const row of rows) {
    const open = (await paymentsOfBooking(deps.pool, row.id)).filter((p) =>
      isOpenPaymentStatus(p.status),
    );
    let blocked = false;
    for (const payment of open) {
      const status = await reconcilePayment(deps, payment);
      if (status === null) blocked = true;
      else if (status === 'PROCESSING') {
        // Still being processed (bank transfer, 3-D Secure in progress): wait a while; after
        // that, expire anyway. A later success is then handled as a late payment (§8.3).
        if (!row.patience_over) blocked = true;
      } else if (isOpenPaymentStatus(status) && payment.providerPaymentId) {
        try {
          await deps.provider.cancelPayment(payment.providerPaymentId);
          await recordPaymentStatus(deps, {
            provider: payment.provider,
            paymentId: payment.id,
            status: 'CANCELLED',
            at: new Date(),
          });
        } catch (error) {
          deps.logger?.warn({ err: error, paymentId: payment.id }, 'Could not cancel attempt');
          blocked = true;
        }
      }
    }
    if (blocked) {
      result.skipped += 1;
      continue;
    }

    const outcome = await inReservationTransaction(deps.pool, async (client) => {
      const booking = await lockBooking(client, row.id);
      if (booking?.status !== 'PENDING_PAYMENT') return booking?.status ?? null;
      // Attempts without a provider id never reached the provider: nothing to pay.
      await client.query(
        `UPDATE payments SET status = 'CANCELLED'
         WHERE booking_id = $1 AND status IN ('CREATED', 'REQUIRES_ACTION')`,
        [booking.id],
      );
      await expirePendingBooking(client, booking);
      return 'EXPIRED' as const;
    });
    if (outcome === 'EXPIRED') result.expired += 1;
    else if (outcome === 'CONFIRMED') result.confirmed += 1;
    else result.skipped += 1;
  }
  return result;
}

export interface ReconcileResult {
  checked: number;
  refundsSettled: number;
}

/**
 * Reconciliation job (every 5 minutes on the leader): payments that have stayed open for more
 * than two minutes are checked with the provider (catches webhooks that never arrived), and
 * refunds the provider accepted but has not reported settled are checked through the
 * payment's refunded amount.
 */
export async function reconcileOpenPayments(
  deps: PaymentDeps,
  limit = 100,
): Promise<ReconcileResult> {
  const { rows } = await deps.pool.query<{ id: string }>(
    `SELECT id FROM payments
     WHERE status IN ('CREATED', 'REQUIRES_ACTION', 'PROCESSING')
       AND provider_payment_id IS NOT NULL AND created_at < now() - interval '2 minutes'
     ORDER BY created_at LIMIT $1`,
    [limit],
  );
  let checked = 0;
  for (const { id } of rows) {
    const payment = await findPayment(deps.pool, id);
    if (payment && isOpenPaymentStatus(payment.status)) {
      await reconcilePayment(deps, payment);
      checked += 1;
    }
  }

  const { rows: submitted } = await deps.pool.query<{
    id: string;
    amount_minor: string;
    provider_payment_id: string;
    provider_refund_id: string | null;
  }>(
    `SELECT r.id, r.amount_minor, p.provider_payment_id, r.provider_refund_id
     FROM refunds r JOIN payments p ON p.id = r.payment_id
     WHERE r.status = 'SUBMITTED' AND r.updated_at < now() - interval '2 minutes'
       AND p.provider_payment_id IS NOT NULL
     LIMIT $1`,
    [limit],
  );
  let refundsSettled = 0;
  for (const refund of submitted) {
    try {
      const remote = await deps.provider.getPayment(refund.provider_payment_id);
      if (remote.amountRefundedMinor >= Number(refund.amount_minor)) {
        await applyRefundResult(deps.pool, refund.id, {
          status: 'SUCCEEDED',
          providerRefundId: refund.provider_refund_id,
        });
        refundsSettled += 1;
      }
    } catch (error) {
      deps.logger?.warn({ err: error, refundId: refund.id }, 'Refund reconciliation failed');
    }
  }
  return { checked, refundsSettled };
}
