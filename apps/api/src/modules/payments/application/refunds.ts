import type pg from 'pg';
import type { LogSink } from '../../../platform/logging/log-sink.js';
import { markBookingRefunded } from '../../bookings/application/booking-transitions.js';
import { insertOutboxEvent, lockBooking } from '../../bookings/infrastructure/bookings.repo.js';
import { inReservationTransaction } from '../../reservations/index.js';
import {
  findRefund,
  findRefundForEvent,
  lockPayment,
  lockRefund,
} from '../infrastructure/payments.repo.js';
import {
  PaymentProviderError,
  type PaymentProvider,
  type PaymentProviderName,
  type RefundStatus,
} from '../providers/payment-provider.interface.js';

export interface RefundDeps {
  pool: pg.Pool;
  provider: PaymentProvider;
  logger?: LogSink;
}

/** Retry delays for refunds the provider could not take: 1, 2, 4 … minutes, capped at 1 h. */
const backoffSeconds = (attempts: number) => Math.min(3600, 60 * 2 ** Math.max(0, attempts - 1));
const MAX_REFUND_ATTEMPTS = 12;

/**
 * Settles a refund in one transaction (lock order: payment → refund → booking). The payment
 * becomes REFUNDED or PARTIALLY_REFUNDED; a booking waiting in REFUND_PENDING becomes REFUNDED
 * once none of its refunds is still open. Idempotent.
 */
export async function applyRefundResult(
  pool: pg.Pool,
  refundId: string,
  result: { status: RefundStatus; providerRefundId?: string | null; failure?: string | null },
): Promise<void> {
  const known = await findRefund(pool, refundId);
  if (!known) return;
  await inReservationTransaction(pool, async (client) => {
    const payment = await lockPayment(client, known.paymentId);
    const refund = await lockRefund(client, refundId);
    if (!payment || !refund || refund.status === 'SUCCEEDED' || refund.status === 'FAILED') return;

    if (result.status === 'PENDING') {
      await client.query(
        `UPDATE refunds SET status = 'SUBMITTED',
                provider_refund_id = coalesce(provider_refund_id, $2)
         WHERE id = $1`,
        [refund.id, result.providerRefundId ?? null],
      );
      return;
    }
    if (result.status === 'FAILED') {
      await client.query(
        `UPDATE refunds SET status = 'FAILED', failure_message = $2,
                provider_refund_id = coalesce(provider_refund_id, $3)
         WHERE id = $1`,
        [
          refund.id,
          result.failure ?? 'The provider declined the refund',
          result.providerRefundId ?? null,
        ],
      );
      await insertOutboxEvent(client, 'refund', refund.id, 'refund.failed', {
        refundId: refund.id,
        bookingId: refund.bookingId,
      });
      return;
    }

    await client.query(
      `UPDATE refunds SET status = 'SUCCEEDED', succeeded_at = now(),
              provider_refund_id = coalesce(provider_refund_id, $2)
       WHERE id = $1`,
      [refund.id, result.providerRefundId ?? null],
    );
    const { rows } = await client.query<{ refunded: string }>(
      `SELECT coalesce(sum(amount_minor), 0) AS refunded FROM refunds
       WHERE payment_id = $1 AND status = 'SUCCEEDED'`,
      [payment.id],
    );
    const refunded = Number(rows[0]!.refunded);
    await client.query(`UPDATE payments SET status = $2 WHERE id = $1`, [
      payment.id,
      refunded >= payment.amountMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
    ]);
    await insertOutboxEvent(client, 'refund', refund.id, 'refund.succeeded', {
      refundId: refund.id,
      bookingId: refund.bookingId,
    });

    const booking = await lockBooking(client, refund.bookingId);
    if (booking?.status !== 'REFUND_PENDING') return;
    const { rows: open } = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM refunds
       WHERE booking_id = $1 AND status IN ('PENDING', 'SUBMITTED')`,
      [booking.id],
    );
    if (open[0]!.n === 0) await markBookingRefunded(client, booking);
  });
}

/**
 * Sends a PENDING refund to the provider (outside any transaction) with the refund's own
 * idempotency key, so a retry after a timeout can never refund twice. Provider failures are
 * retried with backoff by the refund job; non-retryable ones are marked FAILED for an operator.
 */
export async function submitRefund(deps: RefundDeps, refundId: string): Promise<void> {
  const { rows } = await deps.pool.query<{
    status: string;
    amount_minor: string;
    idempotency_key: string;
    reason: string;
    provider_payment_id: string | null;
    attempts: number;
  }>(
    `SELECT r.status::text AS status, r.amount_minor, r.idempotency_key, r.reason::text AS reason,
            p.provider_payment_id, r.attempts
     FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE r.id = $1`,
    [refundId],
  );
  const refund = rows[0];
  if (!refund || refund.status !== 'PENDING' || !refund.provider_payment_id) return;
  try {
    const result = await deps.provider.refund({
      providerPaymentId: refund.provider_payment_id,
      amountMinor: Number(refund.amount_minor),
      idempotencyKey: refund.idempotency_key,
      reason: refund.reason as Parameters<PaymentProvider['refund']>[0]['reason'],
    });
    await applyRefundResult(deps.pool, refundId, {
      status: result.status,
      providerRefundId: result.providerRefundId,
    });
  } catch (error) {
    const retryable = !(error instanceof PaymentProviderError) || error.retryable;
    const attempts = refund.attempts + 1;
    const message = error instanceof Error ? error.message : String(error);
    await deps.pool.query(
      `UPDATE refunds SET attempts = $2, failure_message = $3,
              next_attempt_at = now() + make_interval(secs => $4),
              status = CASE WHEN $5 THEN status ELSE 'FAILED' END
       WHERE id = $1 AND status = 'PENDING'`,
      [
        refundId,
        attempts,
        message,
        backoffSeconds(attempts),
        retryable && attempts < MAX_REFUND_ATTEMPTS,
      ],
    );
    deps.logger?.error({ err: error, refundId, attempts }, 'Refund could not be submitted');
    throw error;
  }
}

/** Refund job: submits refunds that are due (new ones and retries after provider errors). */
export async function submitDueRefunds(deps: RefundDeps, limit = 20): Promise<number> {
  const { rows } = await deps.pool.query<{ id: string }>(
    `SELECT id FROM refunds WHERE status = 'PENDING' AND next_attempt_at <= now()
     ORDER BY next_attempt_at LIMIT $1`,
    [limit],
  );
  let submitted = 0;
  for (const row of rows) {
    try {
      await submitRefund(deps, row.id);
      submitted += 1;
    } catch {
      // Logged and rescheduled by submitRefund.
    }
  }
  return submitted;
}

/** refund.* webhook: returns false when the refund cannot be matched yet (retry later). */
export async function recordRefundEvent(
  pool: pg.Pool,
  event: {
    provider: PaymentProviderName;
    providerRefundId: string | null;
    providerPaymentId: string | null;
    amountMinor: number | null;
    refundStatus: RefundStatus | null;
    failure: { code: string; message: string } | null;
  },
): Promise<boolean> {
  const refund = await findRefundForEvent(pool, event);
  if (!refund || !event.refundStatus) return false;
  await applyRefundResult(pool, refund.id, {
    status: event.refundStatus,
    providerRefundId: event.providerRefundId,
    failure: event.failure?.message ?? null,
  });
  return true;
}
