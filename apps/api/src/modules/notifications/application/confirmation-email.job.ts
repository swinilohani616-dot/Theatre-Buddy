import { createHash } from 'node:crypto';
import type pg from 'pg';
import type { LogSink } from '../../../platform/logging/log-sink.js';
import { ticketToken } from '../../ticketing/application/issue-tickets.js';
import type { TicketSigner } from '../../ticketing/ticket-signer.js';
import { renderBookingConfirmationEmail } from '../booking-confirmation-email.js';
import type { EmailSender } from '../smtp-email-sender.js';
import { seatLabelOrder } from '../../bookings/infrastructure/seat-label-order.js';
import { SHOW_CANCELLED_TEMPLATE } from './enqueue.js';
import { sendShowCancelledEmail } from './show-cancelled-email.job.js';

export interface EmailJobDeps {
  pool: pg.Pool;
  sender: EmailSender;
  signer: TicketSigner;
  webBaseUrl: string;
  logger?: LogSink;
}

const MAX_ATTEMPTS = 8;
/** 30 s, 1 min, 2 min … capped at 1 h. */
const backoffSeconds = (attempts: number) => Math.min(3600, 30 * 2 ** Math.max(0, attempts - 1));

interface EmailData {
  status: string;
  contact_email: string;
  full_name: string;
  booking_ref: string;
  event_title: string;
  venue_name: string;
  address: string;
  hall_name: string;
  starts_at: Date;
  timezone: string;
  total_minor: string;
  currency: string;
}

async function sendOne(deps: EmailJobDeps, bookingId: string): Promise<string | null> {
  const { rows } = await deps.pool.query<EmailData>(
    `SELECT b.status::text AS status, b.contact_email::text AS contact_email, u.full_name,
            b.booking_ref, e.title AS event_title, v.name AS venue_name,
            concat_ws(', ', v.address_line1, v.address_line2, v.postal_code) AS address,
            h.name AS hall_name, s.starts_at, v.timezone, b.total_minor, b.currency
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     JOIN shows s ON s.id = b.show_id
     JOIN events e ON e.id = s.event_id
     JOIN halls h ON h.id = s.hall_id
     JOIN venues v ON v.id = h.venue_id
     WHERE b.id = $1`,
    [bookingId],
  );
  const booking = rows[0];
  // Cancelled before the email went out: there are no valid tickets to send.
  if (booking?.status !== 'CONFIRMED') return null;
  const { rows: tickets } = await deps.pool.query<{
    id: string;
    show_id: string;
    seat_label: string;
    category: string;
    issued_at: Date;
  }>(
    `SELECT t.id, t.show_id, bs.seat_label, bs.category_name AS category, t.issued_at
     FROM tickets t JOIN booking_seats bs ON bs.id = t.booking_seat_id
     WHERE t.booking_id = $1 AND t.status = 'VALID' ORDER BY ${seatLabelOrder('bs.seat_label')}`,
    [bookingId],
  );
  const message = await renderBookingConfirmationEmail({
    customerName: booking.full_name,
    bookingRef: booking.booking_ref,
    eventTitle: booking.event_title,
    venueName: booking.venue_name,
    venueAddress: booking.address,
    hallName: booking.hall_name,
    startsAt: booking.starts_at,
    timezone: booking.timezone,
    seats: tickets.map((t) => ({ label: t.seat_label, category: t.category })),
    total: { amountMinor: Number(booking.total_minor), currency: booking.currency },
    tickets: tickets.map((t) => ({
      seatLabel: t.seat_label,
      token: ticketToken(deps.signer, {
        ticketId: t.id,
        showId: t.show_id,
        seatLabel: t.seat_label,
        bookingRef: booking.booking_ref,
        issuedAt: t.issued_at,
      }),
    })),
    bookingUrl: `${deps.webBaseUrl}/bookings/${bookingId}`,
  });
  const sent = await deps.sender.send({
    ...message,
    to: booking.contact_email,
    headers: { 'X-Theatre-Buddy-Booking': booking.booking_ref },
  });
  await deps.pool.query(`UPDATE notification_log SET recipient_hash = $2 WHERE booking_id = $1`, [
    bookingId,
    createHash('sha256').update(booking.contact_email.toLowerCase()).digest('hex'),
  ]);
  return sent.messageId;
}

export interface EmailJobResult {
  sent: number;
  failed: number;
  skipped: number;
}

/**
 * Sends queued booking confirmation emails (worker job; rows are queued once per booking by
 * the confirmation transaction). Rows are leased with SKIP LOCKED, so two workers never send
 * the same one; a crash after sending but before marking SENT can resend once
 * (at-least-once, as docs/07 §9 accepts for email).
 */
export async function sendQueuedConfirmationEmails(
  deps: EmailJobDeps,
  batch = 10,
): Promise<EmailJobResult> {
  const { rows } = await deps.pool.query<{
    id: string;
    booking_id: string;
    attempts: number;
    template: string;
  }>(
    `UPDATE notification_log n
     SET status = 'SENDING', attempts = n.attempts + 1,
         locked_until = now() + interval '2 minutes'
     FROM (SELECT id FROM notification_log
           WHERE status IN ('PENDING', 'SENDING') AND next_attempt_at <= now()
             AND (locked_until IS NULL OR locked_until < now())
           ORDER BY created_at LIMIT $1
           FOR UPDATE SKIP LOCKED) due
     WHERE n.id = due.id
     RETURNING n.id, n.booking_id, n.attempts, n.template`,
    [batch],
  );
  const result: EmailJobResult = { sent: 0, failed: 0, skipped: 0 };
  for (const row of rows) {
    try {
      // Phase 8B: the queue also carries "show cancelled" emails.
      const messageId =
        row.template === SHOW_CANCELLED_TEMPLATE
          ? await sendShowCancelledEmail(deps, row.booking_id, row.id)
          : await sendOne(deps, row.booking_id);
      if (messageId === null) {
        await deps.pool.query(
          `UPDATE notification_log SET status = 'FAILED', locked_until = NULL,
                  last_error = 'Nothing to send for this booking any more' WHERE id = $1`,
          [row.id],
        );
        result.skipped += 1;
        continue;
      }
      await deps.pool.query(
        `UPDATE notification_log SET status = 'SENT', sent_at = now(), locked_until = NULL,
                provider_message_id = $2, last_error = NULL WHERE id = $1`,
        [row.id, messageId],
      );
      result.sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const final = row.attempts >= MAX_ATTEMPTS;
      await deps.pool.query(
        `UPDATE notification_log
         SET status = $2, locked_until = NULL, last_error = $3,
             next_attempt_at = now() + make_interval(secs => $4)
         WHERE id = $1`,
        [row.id, final ? 'FAILED' : 'PENDING', message, backoffSeconds(row.attempts)],
      );
      deps.logger?.warn({ err: error, bookingId: row.booking_id }, 'Confirmation email failed');
      result.failed += 1;
    }
  }
  return result;
}
