import type { TxClient } from '../../reservations/index.js';
import { generateTicketCode } from '../../bookings/domain/booking-ref.js';
import type { TicketSigner } from '../ticket-signer.js';
import { seatLabelOrder } from '../../bookings/infrastructure/seat-label-order.js';

/**
 * Issues one ticket per ACTIVE booking seat, inside the confirmation transaction (docs/07 §7.2).
 * Idempotent: `tickets.booking_seat_id` is UNIQUE, so a replayed confirmation issues nothing
 * new. Only the key id is stored; the QR token is re-created from the row when needed.
 */
export async function issueTicketsInTx(
  client: TxClient,
  input: { bookingId: string; showId: string; signingKeyId: string },
): Promise<number> {
  const { rows: seats } = await client.query<{ id: string }>(
    `SELECT bs.id FROM booking_seats bs
     WHERE bs.booking_id = $1 AND bs.status = 'ACTIVE'
       AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.booking_seat_id = bs.id)
     ORDER BY ${seatLabelOrder('bs.seat_label')}`,
    [input.bookingId],
  );
  if (seats.length === 0) return 0;
  const result = await client.query(
    `INSERT INTO tickets (booking_id, booking_seat_id, show_id, ticket_code, signing_key_id)
     SELECT $1, s.seat, $2, s.code, $3
     FROM unnest($4::uuid[], $5::text[]) AS s(seat, code)
     ON CONFLICT (booking_seat_id) DO NOTHING`,
    [
      input.bookingId,
      input.showId,
      input.signingKeyId,
      seats.map((s) => s.id),
      seats.map(() => generateTicketCode()),
    ],
  );
  return result.rowCount ?? 0;
}

/** Voids every valid ticket of a booking (cancellation or refund). */
export async function voidTicketsInTx(client: TxClient, bookingId: string): Promise<void> {
  await client.query(
    `UPDATE tickets SET status = 'VOID', voided_at = now()
     WHERE booking_id = $1 AND status = 'VALID'`,
    [bookingId],
  );
}

export interface TicketTokenSource {
  ticketId: string;
  showId: string;
  seatLabel: string;
  bookingRef: string;
  issuedAt: Date;
}

/**
 * The signed QR token of a ticket. Ed25519 signatures are deterministic, so the same ticket
 * and key always give the same token (docs/08 §5).
 */
export function ticketToken(signer: TicketSigner, ticket: TicketTokenSource): string {
  return signer.sign({
    ticketId: ticket.ticketId,
    showId: ticket.showId,
    seatLabel: ticket.seatLabel,
    bookingRef: ticket.bookingRef,
    issuedAt: ticket.issuedAt,
  });
}
