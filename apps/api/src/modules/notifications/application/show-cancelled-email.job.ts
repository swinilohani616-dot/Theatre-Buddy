import { createHash } from 'node:crypto';
import { seatLabelOrder } from '../../bookings/infrastructure/seat-label-order.js';
import { renderShowCancelledEmail } from '../show-cancelled-email.js';
import type { EmailJobDeps } from './confirmation-email.job.js';

/**
 * Sends one queued "show cancelled" email (Phase 8B). Returns null, sending nothing, when
 * the booking was not refunded because of a cancellation (nothing to tell the customer).
 */
export async function sendShowCancelledEmail(
  deps: EmailJobDeps,
  bookingId: string,
  notificationId: string,
): Promise<string | null> {
  const { rows } = await deps.pool.query<{
    status: string;
    contact_email: string;
    full_name: string;
    booking_ref: string;
    event_title: string;
    venue_name: string;
    hall_name: string;
    starts_at: Date;
    timezone: string;
    refund_minor: string;
    currency: string;
    reason: string | null;
  }>(
    `SELECT b.status::text AS status, b.contact_email::text AS contact_email, u.full_name,
            b.booking_ref, e.title AS event_title, v.name AS venue_name, h.name AS hall_name,
            s.starts_at, v.timezone, b.currency, c.reason,
            coalesce((SELECT sum(r.amount_minor) FROM refunds r
                      WHERE r.booking_id = b.id AND r.reason = 'SHOW_CANCELLED'), 0) AS refund_minor
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     JOIN shows s ON s.id = b.show_id
     JOIN events e ON e.id = s.event_id
     JOIN halls h ON h.id = s.hall_id
     JOIN venues v ON v.id = h.venue_id
     LEFT JOIN show_cancellations c ON c.show_id = s.id
     WHERE b.id = $1`,
    [bookingId],
  );
  const booking = rows[0];
  if (!booking || !booking.reason || !['REFUND_PENDING', 'REFUNDED'].includes(booking.status)) {
    return null;
  }
  const { rows: seats } = await deps.pool.query<{ seat_label: string }>(
    `SELECT seat_label FROM booking_seats WHERE booking_id = $1
     ORDER BY ${seatLabelOrder('seat_label')}`,
    [bookingId],
  );
  const message = renderShowCancelledEmail({
    customerName: booking.full_name,
    bookingRef: booking.booking_ref,
    eventTitle: booking.event_title,
    venueName: booking.venue_name,
    hallName: booking.hall_name,
    startsAt: booking.starts_at,
    timezone: booking.timezone,
    seats: seats.map((s) => s.seat_label),
    refund: { amountMinor: Number(booking.refund_minor), currency: booking.currency },
    reason: booking.reason,
  });
  const sent = await deps.sender.send({
    ...message,
    to: booking.contact_email,
    headers: { 'X-Theatre-Buddy-Booking': booking.booking_ref },
  });
  await deps.pool.query(`UPDATE notification_log SET recipient_hash = $2 WHERE id = $1`, [
    notificationId,
    createHash('sha256').update(booking.contact_email.toLowerCase()).digest('hex'),
  ]);
  return sent.messageId;
}
