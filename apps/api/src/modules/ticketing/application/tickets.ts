import type {
  TicketListResponse,
  TicketStatus,
  TicketVerifyRequest,
  TicketVerifyResponse,
  TicketScanResult,
} from '@theatre-buddy/contracts';
import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import { isoSql } from '../../reservations/index.js';
import type { TicketSigner } from '../ticket-signer.js';
import { ticketToken } from './issue-tickets.js';
import { seatLabelOrder } from '../../bookings/infrastructure/seat-label-order.js';

interface TicketRow {
  id: string;
  booking_id: string;
  booking_ref: string;
  user_id: string;
  show_id: string;
  seat_label: string;
  category: string;
  status: TicketStatus;
  issued_at: Date;
}

const TICKET_SELECT = `SELECT t.id, t.booking_id, b.booking_ref, b.user_id, t.show_id,
    bs.seat_label, bs.category_name AS category, t.status::text AS status, t.issued_at
  FROM tickets t
  JOIN bookings b ON b.id = t.booking_id
  JOIN booking_seats bs ON bs.id = t.booking_seat_id`;

const tokenOf = (signer: TicketSigner, t: TicketRow) =>
  ticketToken(signer, {
    ticketId: t.id,
    showId: t.show_id,
    seatLabel: t.seat_label,
    bookingRef: t.booking_ref,
    issuedAt: t.issued_at,
  });

/** GET /bookings/{id}/tickets (owner only; others get 404). */
export async function listBookingTickets(
  pool: pg.Pool,
  signer: TicketSigner,
  input: { bookingId: string; userId: string },
): Promise<TicketListResponse> {
  const { rows: bookings } = await pool.query<{ booking_ref: string; user_id: string }>(
    `SELECT booking_ref, user_id FROM bookings WHERE id = $1`,
    [input.bookingId],
  );
  const booking = bookings[0];
  if (!booking || booking.user_id !== input.userId) {
    throw new DomainError('NOT_FOUND', { detail: 'Booking not found.' });
  }
  const { rows } = await pool.query<TicketRow>(
    `${TICKET_SELECT} WHERE t.booking_id = $1 ORDER BY ${seatLabelOrder('bs.seat_label')}`,
    [input.bookingId],
  );
  return {
    bookingId: input.bookingId,
    bookingRef: booking.booking_ref,
    tickets: rows.map((t) => ({
      ticketId: t.id,
      seatLabel: t.seat_label,
      category: t.category,
      status: t.status,
      qr: tokenOf(signer, t),
      qrSvgUrl: `/api/v1/tickets/${t.id}/qr.svg`,
    })),
  };
}

/** The signed token of one ticket, for its owner only (GET /tickets/{id}/qr.svg). */
export async function ownedTicketToken(
  pool: pg.Pool,
  signer: TicketSigner,
  input: { ticketId: string; userId: string },
): Promise<string> {
  const { rows } = await pool.query<TicketRow>(`${TICKET_SELECT} WHERE t.id = $1`, [
    input.ticketId,
  ]);
  const ticket = rows[0];
  if (!ticket || ticket.user_id !== input.userId) {
    throw new DomainError('NOT_FOUND', { detail: 'Ticket not found.' });
  }
  return tokenOf(signer, ticket);
}

/** The venue a show belongs to (for the scanner's staff check); undefined if no such show. */
export async function venueOfShow(pool: pg.Pool, showId: string): Promise<string | undefined> {
  const { rows } = await pool.query<{ venue_id: string }>(
    `SELECT h.venue_id FROM shows s JOIN halls h ON h.id = s.hall_id WHERE s.id = $1`,
    [showId],
  );
  return rows[0]?.venue_id;
}

/**
 * POST /tickets/verify (docs/04 §10). The signature is checked first (offline-capable, no
 * database); then a single conditional UPDATE marks the ticket USED only if it is still VALID.
 * PostgreSQL serialises concurrent scans on the row, so exactly one scan wins and every later
 * one reports ALREADY_USED with the first scan's time. Every scan is recorded in ticket_scans.
 */
export async function verifyTicket(
  pool: pg.Pool,
  signer: TicketSigner,
  input: TicketVerifyRequest & { scannedBy: string },
): Promise<TicketVerifyResponse> {
  const verification = signer.verify(input.qr, { showId: input.showId });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let result: TicketScanResult;
    let ticketId: string | null = null;
    let firstScannedAt: string | null = null;
    let seatLabel: string | null = null;
    let bookingRef: string | null = null;

    if (verification.result === 'VALID' || verification.result === 'WRONG_SHOW') {
      ticketId = verification.claims.ticketId;
      seatLabel = verification.claims.seatLabel;
      bookingRef = verification.claims.bookingRef;
    }
    if (verification.result === 'VALID') {
      const used = await client.query<{ id: string }>(
        `UPDATE tickets SET status = 'USED', used_at = now()
         WHERE id = $1 AND show_id = $2 AND status = 'VALID' RETURNING id`,
        [ticketId, input.showId],
      );
      if (used.rowCount) {
        result = 'ACCEPTED';
      } else {
        const { rows } = await client.query<{ status: TicketStatus; used_at: string | null }>(
          `SELECT status::text AS status, ${isoSql('used_at')} AS used_at FROM tickets
           WHERE id = $1`,
          [ticketId],
        );
        const ticket = rows[0];
        if (ticket?.status === 'USED') {
          result = 'ALREADY_USED';
          firstScannedAt = ticket.used_at;
        } else {
          // VOID, or a signed ticket that no longer exists (booking deleted): not admissible.
          result = 'VOID';
          if (!ticket) ticketId = null;
        }
      }
    } else if (verification.result === 'WRONG_SHOW') {
      result = 'WRONG_SHOW';
      const exists = await client.query(`SELECT 1 FROM tickets WHERE id = $1`, [ticketId]);
      if (!exists.rowCount) ticketId = null;
    } else {
      // MALFORMED, UNKNOWN_KEY and BAD_SIGNATURE all look the same to the scanner.
      result = 'BAD_SIGNATURE';
    }

    const { rows: scan } = await client.query<{ scanned_at: string }>(
      `INSERT INTO ticket_scans (ticket_id, show_id, scanned_by, device_id, result)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${isoSql('scanned_at')} AS scanned_at`,
      [ticketId, input.showId, input.scannedBy, input.deviceId, result],
    );
    await client.query('COMMIT');
    return {
      result,
      seatLabel,
      bookingRef,
      scannedAt: scan[0]!.scanned_at,
      firstScannedAt,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
