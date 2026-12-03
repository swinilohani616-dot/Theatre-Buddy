import type {
  BookingDetail,
  BookingListItem,
  BookingStatus,
  MyBookingsQuery,
  MyBookingsResponse,
  PaymentProviderName,
  PaymentStatus,
  TicketStatus,
} from '@theatre-buddy/contracts';
import type pg from 'pg';
import { DomainError } from '../../../platform/http/domain-error.js';
import { isoSql } from '../../reservations/index.js';
import { cancellationInfo } from '../domain/cancellation-policy.js';
import { seatLabelOrder } from '../infrastructure/seat-label-order.js';

/** Who may read a booking: its owner, or staff of the theatre (checked by the caller). */
export type BookingReader = { userId: string; canReadVenue: (venueId: string) => Promise<boolean> };

interface DetailRow {
  id: string;
  booking_ref: string;
  status: BookingStatus;
  user_id: string;
  venue_id: string;
  show_id: string;
  starts_at: string;
  event_title: string;
  venue_name: string;
  hall_name: string;
  timezone: string;
  subtotal_minor: string;
  discount_minor: string;
  fee_minor: string;
  tax_minor: string;
  total_minor: string;
  currency: string;
  payment_deadline: string;
  created_at: string;
  coupon_code: string | null;
  now: Date;
}

/** GET /bookings/{id} (docs/04 §8). Others' bookings are 404 (docs/08 §4.10). */
export async function getBookingDetail(
  pool: pg.Pool,
  bookingId: string,
  reader: BookingReader,
): Promise<BookingDetail> {
  const { rows } = await pool.query<DetailRow>(
    `SELECT b.id, b.booking_ref, b.status::text AS status, b.user_id, v.id AS venue_id,
            s.id AS show_id, ${isoSql('s.starts_at')} AS starts_at, e.title AS event_title,
            v.name AS venue_name, h.name AS hall_name, v.timezone,
            b.subtotal_minor, b.discount_minor, b.fee_minor, b.tax_minor, b.total_minor,
            b.currency, ${isoSql('b.payment_deadline')} AS payment_deadline,
            ${isoSql('b.created_at')} AS created_at, c.code::text AS coupon_code, now() AS now
     FROM bookings b
     JOIN shows s ON s.id = b.show_id
     JOIN events e ON e.id = s.event_id
     JOIN halls h ON h.id = s.hall_id
     JOIN venues v ON v.id = h.venue_id
     LEFT JOIN coupons c ON c.id = b.coupon_id
     WHERE b.id = $1`,
    [bookingId],
  );
  const row = rows[0];
  if (!row || (row.user_id !== reader.userId && !(await reader.canReadVenue(row.venue_id)))) {
    throw new DomainError('NOT_FOUND', { detail: 'Booking not found.' });
  }
  const money = (value: string) => ({ amountMinor: Number(value), currency: row.currency });

  const [seats, payments, tickets] = await Promise.all([
    pool.query<{ label: string; category: string; price_minor: string }>(
      `SELECT seat_label AS label, category_name AS category, price_minor FROM booking_seats
       WHERE booking_id = $1 ORDER BY ${seatLabelOrder('seat_label')}`,
      [bookingId],
    ),
    pool.query<{ status: PaymentStatus; provider: PaymentProviderName; processing: boolean }>(
      `SELECT status::text AS status, provider::text AS provider,
              bool_or(status = 'PROCESSING') OVER () AS processing
       FROM payments WHERE booking_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
      [bookingId],
    ),
    pool.query<{ id: string; seat_label: string; status: TicketStatus }>(
      `SELECT t.id, bs.seat_label, t.status::text AS status
       FROM tickets t JOIN booking_seats bs ON bs.id = t.booking_seat_id
       WHERE t.booking_id = $1 ORDER BY ${seatLabelOrder('bs.seat_label')}`,
      [bookingId],
    ),
  ]);
  const latest = payments.rows[0];
  const total = money(row.total_minor);

  return {
    bookingId: row.id,
    bookingRef: row.booking_ref,
    status: row.status,
    show: {
      id: row.show_id,
      startsAt: row.starts_at,
      eventTitle: row.event_title,
      venueName: row.venue_name,
      hallName: row.hall_name,
      timezone: row.timezone,
    },
    seats: seats.rows.map((s) => ({
      label: s.label,
      category: s.category,
      price: money(s.price_minor),
    })),
    subtotal: money(row.subtotal_minor),
    discount: money(row.discount_minor),
    fees: money(row.fee_minor),
    tax: money(row.tax_minor),
    total,
    paymentDeadline: row.status === 'PENDING_PAYMENT' ? row.payment_deadline : null,
    payment: latest ? { status: latest.status, provider: latest.provider } : null,
    tickets: tickets.rows.map((t) => ({
      ticketId: t.id,
      seatLabel: t.seat_label,
      status: t.status,
    })),
    createdAt: row.created_at,
    coupon: row.coupon_code ? { code: row.coupon_code } : null,
    cancellation: cancellationInfo({
      status: row.status,
      total,
      showStartsAt: new Date(row.starts_at),
      now: row.now,
      paymentInProgress: latest?.status === 'PROCESSING',
    }),
  };
}

/**
 * Opaque cursor: the last item's id, base64url-encoded. The query compares against that
 * booking's own (created_at, id), so the keyset keeps the database's full time precision.
 */
const encodeCursor = (id: string) => Buffer.from(id).toString('base64url');

function decodeCursor(cursor: string): string {
  const id = Buffer.from(cursor, 'base64url').toString('utf8');
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return id;
  throw new DomainError('VALIDATION_FAILED', {
    detail: 'The page cursor is not valid.',
    fields: [{ path: 'cursor', message: 'Invalid cursor' }],
  });
}

/** GET /me/bookings: the caller's bookings, newest first, keyset-paginated. */
export async function listMyBookings(
  pool: pg.Pool,
  userId: string,
  query: MyBookingsQuery,
): Promise<MyBookingsResponse> {
  const after = query.cursor ? decodeCursor(query.cursor) : null;
  const { rows } = await pool.query<{
    id: string;
    booking_ref: string;
    status: BookingStatus;
    show_id: string;
    starts_at: string;
    event_title: string;
    poster_url: string | null;
    venue_name: string;
    hall_name: string;
    timezone: string;
    seat_labels: string[];
    total_minor: string;
    currency: string;
    payment_deadline: string;
    created_at: string;
  }>(
    `SELECT b.id, b.booking_ref, b.status::text AS status, s.id AS show_id,
            ${isoSql('s.starts_at')} AS starts_at, e.title AS event_title,
            e.poster_url, v.name AS venue_name, h.name AS hall_name, v.timezone,
            ARRAY(SELECT bs.seat_label::text FROM booking_seats bs WHERE bs.booking_id = b.id
                  ORDER BY ${seatLabelOrder('bs.seat_label')}) AS seat_labels,
            b.total_minor, b.currency, ${isoSql('b.payment_deadline')} AS payment_deadline,
            ${isoSql('b.created_at')} AS created_at
     FROM bookings b
     JOIN shows s ON s.id = b.show_id
     JOIN events e ON e.id = s.event_id
     JOIN halls h ON h.id = s.hall_id
     JOIN venues v ON v.id = h.venue_id
     WHERE b.user_id = $1
       AND ($2::uuid IS NULL OR (b.created_at, b.id) <
            (SELECT c.created_at, c.id FROM bookings c WHERE c.id = $2 AND c.user_id = $1))
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT $3`,
    [userId, after, query.limit + 1],
  );
  const page = rows.slice(0, query.limit);
  const items: BookingListItem[] = page.map((r) => ({
    bookingId: r.id,
    bookingRef: r.booking_ref,
    status: r.status,
    show: {
      id: r.show_id,
      startsAt: r.starts_at,
      eventTitle: r.event_title,
      posterUrl: r.poster_url,
      venueName: r.venue_name,
      hallName: r.hall_name,
      timezone: r.timezone,
    },
    seatLabels: r.seat_labels,
    total: { amountMinor: Number(r.total_minor), currency: r.currency },
    paymentDeadline: r.status === 'PENDING_PAYMENT' ? r.payment_deadline : null,
    createdAt: r.created_at,
  }));
  const last = page[page.length - 1];
  return {
    items,
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.id) : null,
  };
}
