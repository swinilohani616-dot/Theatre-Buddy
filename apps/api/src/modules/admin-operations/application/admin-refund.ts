import type { AdminRefundResponse, BookingStatus } from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { Actor } from '../../audit/audit.service.js';
import {
  cancelConfirmedBooking,
  markBookingRefunded,
} from '../../bookings/application/booking-transitions.js';
import {
  findBooking,
  insertOutboxEvent,
  lockBooking,
} from '../../bookings/infrastructure/bookings.repo.js';
import type { PaymentDeps } from '../../payments/application/record-payment-status.js';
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
import { recordAudit } from '../infrastructure/audit-sql.js';
import type { VenueScope } from './venue-scope.js';

/** Why "Refund booking" is not offered, or null when it is (shown on the booking page). */
export function refundBlockedReason(status: BookingStatus): string | null {
  switch (status) {
    case 'CONFIRMED':
      return null;
    case 'PENDING_PAYMENT':
      return 'The booking is not paid yet. The customer can release the seats instead.';
    case 'REFUND_PENDING':
      return 'A refund is already on its way.';
    case 'REFUNDED':
      return 'This booking has already been refunded.';
    default:
      return 'Nothing was paid for this booking.';
  }
}

export interface AdminRefundResult {
  status: number;
  body: AdminRefundResponse;
  replayed: boolean;
}

/**
 * POST /admin/bookings/{id}/refund (docs/04 §11): a full refund of a confirmed booking, by a
 * manager of its theatre, at any time (the customer cancellation window does not apply).
 * Uses the checkout's refund machinery: in one transaction the seats go back on sale, the
 * tickets are void, the coupon is released, the booking becomes REFUND_PENDING (event
 * ADMIN_REFUNDED) and a refund of the successful payment is recorded and audited; after
 * commit it is sent to the provider, and the refund job retries failures.
 *
 * Only full refunds: a partial one would leave a CONFIRMED booking whose payment is no longer
 * fully paid, which the invariants (CONFIRMED_BOOKING_UNPAID) forbid, and per-seat refunds
 * would need per-seat cancellation the booking model does not have yet.
 *
 * Retries with the same Idempotency-Key return the first answer (docs/04 §1).
 */
export async function adminRefundBooking(
  deps: PaymentDeps,
  scope: VenueScope,
  actor: Actor,
  input: { bookingId: string; reason: string; idempotencyKey: string },
): Promise<AdminRefundResult> {
  const preview = await findBooking(deps.pool, input.bookingId);
  if (!preview) throw new DomainError('NOT_FOUND', { detail: 'Booking not found.' });
  const { rows } = await deps.pool.query<{ venue_id: string }>(
    `SELECT h.venue_id FROM shows s JOIN halls h ON h.id = s.hall_id WHERE s.id = $1`,
    [preview.showId],
  );
  scope.assertCanManage(rows[0]!.venue_id);

  const ownerKey = ownerKeyOf(actor.user.id);
  const hash = requestHash({
    op: 'admin-refund',
    bookingId: input.bookingId,
    reason: input.reason,
  });
  const begun = await beginIdempotent(deps.pool, ownerKey, input.idempotencyKey, hash);
  if (begun.kind === 'replay') {
    return { status: begun.status, body: begun.body as AdminRefundResponse, replayed: true };
  }

  try {
    const outcome = await inReservationTransaction(deps.pool, async (client) => {
      const booking = await lockBooking(client, input.bookingId);
      if (!booking) throw new DomainError('NOT_FOUND', { detail: 'Booking not found.' });
      const blocked = refundBlockedReason(booking.status);
      if (blocked) {
        throw new DomainError('INVALID_STATE_TRANSITION', {
          detail: blocked,
          meta: { bookingStatus: booking.status },
        });
      }
      const paid = (await paymentsOfBooking(client, booking.id)).find(
        (p) => p.status === 'SUCCEEDED',
      );
      let current = await cancelConfirmedBooking(client, booking, 'ADMIN_REFUNDED');
      let refundId: string | undefined;
      if (current.totalMinor > 0 && paid) {
        refundId = await insertRefund(client, paid, 'ADMIN', current.id);
        if (refundId) {
          await insertOutboxEvent(client, 'refund', refundId, 'refund.requested', {
            refundId,
            bookingId: current.id,
            paymentId: paid.id,
            reason: 'ADMIN',
          });
        }
      } else {
        current = await markBookingRefunded(client, current);
      }
      const amount = { amountMinor: refundId ? current.totalMinor : 0, currency: current.currency };
      await recordAudit(client, actor, {
        action: 'booking.refund',
        entityType: 'booking',
        entityId: current.id,
        before: { status: booking.status },
        after: { status: current.status, refundId: refundId ?? null, amount, reason: input.reason },
      });
      const body: AdminRefundResponse = {
        bookingId: current.id,
        status: current.status,
        refund: refundId ? { id: refundId, amount, status: 'PENDING' } : null,
      };
      const status = current.status === 'REFUND_PENDING' ? 202 : 200;
      await completeIdempotent(client, ownerKey, input.idempotencyKey, status, body);
      return { status, body, refundId };
    });

    if (outcome.refundId) {
      await submitRefund(deps, outcome.refundId).catch((error: unknown) =>
        deps.logger?.warn({ err: error, refundId: outcome.refundId }, 'Refund failed; will retry'),
      );
    }
    return { status: outcome.status, body: outcome.body, replayed: false };
  } catch (error) {
    await abandonIdempotent(deps.pool, ownerKey, input.idempotencyKey).catch(() => undefined);
    throw error;
  }
}
