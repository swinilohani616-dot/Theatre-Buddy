import {
  cancelConfirmedBooking,
  markBookingRefunded,
} from '../../bookings/application/booking-transitions.js';
import { insertOutboxEvent, lockBooking } from '../../bookings/infrastructure/bookings.repo.js';
import { enqueueShowCancelledEmail } from '../../notifications/application/enqueue.js';
import type { PaymentDeps } from '../../payments/application/record-payment-status.js';
import { submitRefund } from '../../payments/application/refunds.js';
import { insertRefund, paymentsOfBooking } from '../../payments/infrastructure/payments.repo.js';
import {
  inReservationTransaction,
  releaseHoldForBooking,
  type TxClient,
} from '../../reservations/index.js';
import { recordAudit } from '../infrastructure/audit-sql.js';

/**
 * The mass refund behind "Cancel show" (docs/04 §11), run by the worker.
 *
 * Cancelling only flips the show to CANCELLED and writes a `show_cancellations` row; from that
 * moment nothing can be held or sold. This job then drains the show in small batches, every
 * step its own short transaction in the engine's lock order, so a show with thousands of
 * bookings never holds locks for long and a crash loses nothing:
 *   1. live holds (choosing or paying) are released (SHOW_CANCELLED): seats free, a live delta;
 *   2. each CONFIRMED booking: seats released, tickets void, coupon released, booking
 *      CONFIRMED → REFUND_PENDING, a full refund recorded (reason SHOW_CANCELLED, keyed by the
 *      payment, so it can never be recorded twice), optionally the email queued; after commit
 *      the refund is sent to the provider (the refund job retries failures);
 *   3. when nothing is left (no live hold, no confirmed booking, no refund still open) and a
 *      short settling time has passed, the cancellation is DONE.
 *
 * Idempotent: every step re-checks state under its lock and does nothing the second time, so
 * running the job twice, or on two workers, refunds each booking exactly once. A payment that
 * succeeds after its hold was released finds the seats gone and is refunded by the payment
 * flow (docs/07 §8.3); late payments for expired bookings are refused re-booking on a
 * cancelled show (`rebookSeatsForLatePayment`).
 */

/** Room for a reservation transaction that read "on sale" just before the flip to commit. */
const SETTLE_SECONDS = 10;

export interface CancellationJobResult {
  shows: number;
  holdsReleased: number;
  bookingsRefunded: number;
  completed: number;
}

export async function processShowCancellations(
  deps: PaymentDeps,
  options: { batchSize?: number; settleSeconds?: number } = {},
): Promise<CancellationJobResult> {
  const batchSize = options.batchSize ?? 25;
  const settleSeconds = options.settleSeconds ?? SETTLE_SECONDS;
  const result: CancellationJobResult = {
    shows: 0,
    holdsReleased: 0,
    bookingsRefunded: 0,
    completed: 0,
  };
  const { rows: jobs } = await deps.pool.query<{ show_id: string; notify_customers: boolean }>(
    `SELECT show_id, notify_customers FROM show_cancellations
     WHERE status = 'IN_PROGRESS' ORDER BY requested_at LIMIT 5`,
  );
  let budget = batchSize;
  for (const job of jobs) {
    result.shows += 1;
    try {
      const holds = await releaseHolds(deps, job.show_id, budget);
      result.holdsReleased += holds.released;
      budget -= holds.attempted;
      const bookings = await refundBookings(deps, job.show_id, job.notify_customers, budget);
      result.bookingsRefunded += bookings.refunded;
      budget -= bookings.attempted;
      if (holds.attempted === 0 && bookings.attempted === 0) {
        if (await completeIfDone(deps, job.show_id, settleSeconds)) result.completed += 1;
      }
      await deps.pool.query(
        `UPDATE show_cancellations SET last_run_at = now(), last_error = NULL WHERE show_id = $1`,
        [job.show_id],
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      deps.logger?.warn({ err: error, showId: job.show_id }, 'Show cancellation step failed');
      await deps.pool.query(
        `UPDATE show_cancellations SET last_run_at = now(), last_error = $2 WHERE show_id = $1`,
        [job.show_id, message.slice(0, 500)],
      );
    }
    if (budget <= 0) break;
  }
  return result;
}

/** Step 1: releases up to `limit` live holds of the show, one transaction each. */
async function releaseHolds(
  deps: PaymentDeps,
  showId: string,
  limit: number,
): Promise<{ attempted: number; released: number }> {
  if (limit <= 0) return { attempted: 0, released: 0 };
  const { rows } = await deps.pool.query<{ id: string }>(
    `SELECT id FROM seat_holds WHERE show_id = $1 AND status IN ('ACTIVE', 'CHECKOUT')
     ORDER BY id LIMIT $2`,
    [showId, limit],
  );
  let released = 0;
  for (const { id } of rows) {
    const done = await inReservationTransaction(deps.pool, async (client) => {
      const { rows: live } = await client.query<{ status: string }>(
        `SELECT status::text AS status FROM seat_holds WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!live[0] || !['ACTIVE', 'CHECKOUT'].includes(live[0].status)) return false;
      await releaseHoldForBooking(client, { holdId: id, reason: 'SHOW_CANCELLED' });
      await client.query(
        `UPDATE show_cancellations SET holds_released = holds_released + 1 WHERE show_id = $1`,
        [showId],
      );
      return true;
    });
    if (done) released += 1;
  }
  return { attempted: rows.length, released };
}

/** Step 2: refunds up to `limit` confirmed bookings, one transaction each. */
async function refundBookings(
  deps: PaymentDeps,
  showId: string,
  notify: boolean,
  limit: number,
): Promise<{ attempted: number; refunded: number }> {
  if (limit <= 0) return { attempted: 0, refunded: 0 };
  const { rows } = await deps.pool.query<{ id: string }>(
    `SELECT id FROM bookings WHERE show_id = $1 AND status = 'CONFIRMED' ORDER BY id LIMIT $2`,
    [showId, limit],
  );
  let refunded = 0;
  for (const { id } of rows) {
    const outcome = await inReservationTransaction(deps.pool, (client) =>
      refundOneBooking(client, id, showId, notify),
    );
    if (!outcome) continue;
    refunded += 1;
    if (outcome.refundId) {
      await submitRefund(deps, outcome.refundId).catch((error: unknown) =>
        // The refund stays PENDING; the refund job retries it with backoff.
        deps.logger?.warn({ err: error, refundId: outcome.refundId }, 'Refund failed; will retry'),
      );
    }
  }
  return { attempted: rows.length, refunded };
}

/** One booking, under its row lock (lock order: booking → seats → show, docs/07 §14). */
async function refundOneBooking(
  client: TxClient,
  bookingId: string,
  showId: string,
  notify: boolean,
): Promise<{ refundId: string | undefined } | null> {
  const booking = await lockBooking(client, bookingId);
  if (booking?.status !== 'CONFIRMED') return null; // already handled
  const paid = (await paymentsOfBooking(client, booking.id)).find((p) => p.status === 'SUCCEEDED');
  let current = await cancelConfirmedBooking(client, booking, 'SHOW_CANCELLED');
  let refundId: string | undefined;
  if (current.totalMinor > 0 && paid) {
    refundId = await insertRefund(client, paid, 'SHOW_CANCELLED', current.id);
    if (refundId) {
      await insertOutboxEvent(client, 'refund', refundId, 'refund.requested', {
        refundId,
        bookingId: current.id,
        paymentId: paid.id,
        reason: 'SHOW_CANCELLED',
      });
    }
  } else {
    current = await markBookingRefunded(client, current);
  }
  if (notify) await enqueueShowCancelledEmail(client, current.id);
  await recordAudit(client, null, {
    action: 'booking.refund.show_cancelled',
    entityType: 'booking',
    entityId: current.id,
    before: { status: 'CONFIRMED' },
    after: {
      status: current.status,
      refundId: refundId ?? null,
      amountMinor: refundId ? current.totalMinor : 0,
    },
  });
  await client.query(
    `UPDATE show_cancellations SET bookings_processed = bookings_processed + 1
     WHERE show_id = $1`,
    [showId],
  );
  return { refundId };
}

/** Step 3: marks the cancellation DONE once nothing is left to do. */
async function completeIfDone(
  deps: PaymentDeps,
  showId: string,
  settleSeconds: number,
): Promise<boolean> {
  const { rows } = await deps.pool.query<{ show_id: string }>(
    `UPDATE show_cancellations c SET status = 'DONE', completed_at = now()
     WHERE c.show_id = $1 AND c.status = 'IN_PROGRESS'
       AND c.requested_at <= now() - make_interval(secs => $2)
       AND NOT EXISTS (SELECT 1 FROM seat_holds h
                       WHERE h.show_id = c.show_id AND h.status IN ('ACTIVE', 'CHECKOUT'))
       AND NOT EXISTS (SELECT 1 FROM bookings b
                       WHERE b.show_id = c.show_id AND b.status = 'CONFIRMED')
       AND NOT EXISTS (SELECT 1 FROM refunds r JOIN bookings b ON b.id = r.booking_id
                       WHERE b.show_id = c.show_id AND r.status IN ('PENDING', 'SUBMITTED'))
     RETURNING c.show_id`,
    [showId, settleSeconds],
  );
  if (rows.length === 0) return false;
  await recordAudit(deps.pool, null, {
    action: 'show.cancellation.completed',
    entityType: 'show',
    entityId: showId,
  });
  return true;
}
