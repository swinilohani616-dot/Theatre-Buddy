import type {
  AdminBookingDetail,
  AdminBookingListItem,
  AdminBookingPage,
  AdminBookingsQuery,
} from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { Queryable } from '../../bookings/infrastructure/bookings.repo.js';
import { seatLabelOrder } from '../../bookings/infrastructure/seat-label-order.js';
import { decodeCursor, encodeCursor, iso, isoOrNull } from '../infrastructure/cursor.js';
import { refundBlockedReason } from './admin-refund.js';
import { buildTimeline } from './booking-timeline.js';
import type { VenueScope } from './venue-scope.js';

interface BookingRow {
  id: string;
  booking_ref: string;
  status: AdminBookingListItem['status'];
  user_email: string;
  full_name: string;
  contact_email: string;
  total_minor: string;
  currency: string;
  created_at: Date;
  show_id: string;
  starts_at: Date;
  show_status: AdminBookingListItem['show']['status'];
  event_title: string;
  venue_id: string;
  venue_name: string;
  hall_name: string;
  timezone: string;
  seat_labels: string[];
}

const BOOKING_SELECT = `
  SELECT b.id, b.booking_ref, b.status::text AS status, u.email::text AS user_email, u.full_name,
         b.contact_email::text AS contact_email, b.total_minor, b.currency, b.created_at,
         s.id AS show_id, s.starts_at, s.status::text AS show_status, e.title AS event_title,
         v.id AS venue_id, v.name AS venue_name, h.name AS hall_name, v.timezone,
         ARRAY(SELECT bs.seat_label FROM booking_seats bs WHERE bs.booking_id = b.id
               ORDER BY ${seatLabelOrder('bs.seat_label')}) AS seat_labels
  FROM bookings b
  JOIN users u ON u.id = b.user_id
  JOIN shows s ON s.id = b.show_id
  JOIN events e ON e.id = s.event_id
  JOIN halls h ON h.id = s.hall_id
  JOIN venues v ON v.id = h.venue_id`;

function toListItem(row: BookingRow): AdminBookingListItem {
  return {
    id: row.id,
    bookingRef: row.booking_ref,
    status: row.status,
    customerEmail: row.user_email,
    customerName: row.full_name,
    show: {
      id: row.show_id,
      startsAt: iso(row.starts_at),
      status: row.show_status,
      eventTitle: row.event_title,
      venueId: row.venue_id,
      venueName: row.venue_name,
      hallName: row.hall_name,
      timezone: row.timezone,
    },
    seatLabels: row.seat_labels,
    total: { amountMinor: Number(row.total_minor), currency: row.currency },
    createdAt: iso(row.created_at),
  };
}

/** "Refund booking" needs a confirmed booking and a manager of its theatre. */
function refundability(
  status: AdminBookingListItem['status'],
  canManage: boolean,
): AdminBookingDetail['refundable'] {
  const reason = refundBlockedReason(status);
  if (reason) return { allowed: false, reason };
  if (!canManage) return { allowed: false, reason: 'Only a manager of this theatre can refund.' };
  return { allowed: true, reason: null };
}

/**
 * GET /admin/bookings: by reference (exact), customer or contact email (substring), show,
 * theatre, show date (theatre time zone) and status, newest first, within the caller's
 * theatres.
 */
export async function searchBookings(
  db: Queryable,
  scope: VenueScope,
  query: AdminBookingsQuery,
): Promise<AdminBookingPage> {
  const after = decodeCursor(query.cursor);
  const email = query.email ? `%${query.email.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const { rows } = await db.query<BookingRow>(
    `${BOOKING_SELECT}
     WHERE ($1::uuid[] IS NULL OR v.id = ANY($1::uuid[]))
       AND ($2::text IS NULL OR b.booking_ref = $2::text)
       AND ($3::text IS NULL OR u.email::text ILIKE $3::text OR b.contact_email::text ILIKE $3::text)
       AND ($4::uuid IS NULL OR s.id = $4::uuid)
       AND ($5::uuid IS NULL OR v.id = $5::uuid)
       AND ($6::date IS NULL OR (s.starts_at AT TIME ZONE v.timezone)::date = $6::date)
       AND ($7::text IS NULL OR b.status::text = $7::text)
       AND ($8::timestamptz IS NULL OR (b.created_at, b.id) < ($8::timestamptz, $9::uuid))
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT $10`,
    [
      scope.venueIds,
      query.ref ?? null,
      email,
      query.showId ?? null,
      query.venueId ?? null,
      query.date ?? null,
      query.status ?? null,
      after?.at ?? null,
      after?.id ?? null,
      query.limit + 1,
    ],
  );
  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    items: page.map(toListItem),
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.created_at, last.id) : null,
  };
}

/** GET /admin/bookings/{id}: everything support needs about one booking. */
export async function getBookingDetail(
  db: Queryable,
  scope: VenueScope,
  bookingId: string,
): Promise<AdminBookingDetail> {
  const { rows } = await db.query<
    BookingRow & {
      user_id: string;
      subtotal_minor: string;
      discount_minor: string;
      fee_minor: string;
      tax_minor: string;
      coupon_code: string | null;
      payment_deadline: Date;
      confirmed_at: Date | null;
    }
  >(
    `${BOOKING_SELECT.replace(
      'SELECT b.id,',
      `SELECT b.user_id, b.subtotal_minor, b.discount_minor, b.fee_minor, b.tax_minor,
              (SELECT c.code::text FROM coupons c WHERE c.id = b.coupon_id) AS coupon_code,
              b.payment_deadline, b.confirmed_at, b.id,`,
    )}
     WHERE b.id = $1`,
    [bookingId],
  );
  const row = rows[0];
  if (!row) throw new DomainError('NOT_FOUND', { detail: 'Booking not found.' });
  scope.assertCanView(row.venue_id);
  const money = (minor: string | number) => ({
    amountMinor: Number(minor),
    currency: row.currency,
  });

  const [seats, payments, refunds, tickets] = await Promise.all([
    db.query<{
      seat_id: string;
      seat_label: string;
      category_name: string;
      price_minor: string;
      status: 'ACTIVE' | 'RELEASED';
    }>(
      `SELECT seat_id, seat_label, category_name, price_minor, status::text AS status
       FROM booking_seats WHERE booking_id = $1 ORDER BY ${seatLabelOrder('seat_label')}`,
      [bookingId],
    ),
    db.query<{
      id: string;
      provider: AdminBookingDetail['payments'][number]['provider'];
      provider_payment_id: string | null;
      amount_minor: string;
      status: AdminBookingDetail['payments'][number]['status'];
      failure_message: string | null;
      created_at: Date;
      succeeded_at: Date | null;
    }>(
      `SELECT id, provider::text AS provider, provider_payment_id, amount_minor,
              status::text AS status, failure_message, created_at, succeeded_at
       FROM payments WHERE booking_id = $1 ORDER BY created_at`,
      [bookingId],
    ),
    db.query<{
      id: string;
      payment_id: string;
      amount_minor: string;
      reason: string;
      status: AdminBookingDetail['refunds'][number]['status'];
      failure_message: string | null;
      created_at: Date;
      succeeded_at: Date | null;
    }>(
      `SELECT id, payment_id, amount_minor, reason::text AS reason, status::text AS status,
              failure_message, created_at, succeeded_at
       FROM refunds WHERE booking_id = $1 ORDER BY created_at`,
      [bookingId],
    ),
    db.query<{
      id: string;
      ticket_code: string;
      seat_label: string;
      status: AdminBookingDetail['tickets'][number]['status'];
      issued_at: Date;
      used_at: Date | null;
      voided_at: Date | null;
      scans: { result: string; scannedAt: string; deviceId: string }[];
    }>(
      `SELECT t.id, t.ticket_code, bs.seat_label, t.status::text AS status, t.issued_at,
              t.used_at, t.voided_at,
              coalesce((SELECT json_agg(json_build_object(
                          'result', sc.result,
                          'scannedAt', to_char(sc.scanned_at AT TIME ZONE 'UTC',
                                               'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                          'deviceId', sc.device_id) ORDER BY sc.scanned_at)
                        FROM ticket_scans sc WHERE sc.ticket_id = t.id), '[]') AS scans
       FROM tickets t JOIN booking_seats bs ON bs.id = t.booking_seat_id
       WHERE t.booking_id = $1 ORDER BY ${seatLabelOrder('bs.seat_label')}`,
      [bookingId],
    ),
  ]);

  const detail: Omit<AdminBookingDetail, 'timeline'> = {
    ...toListItem(row),
    customer: { id: row.user_id, email: row.user_email, fullName: row.full_name },
    contactEmail: row.contact_email,
    subtotal: money(row.subtotal_minor),
    discount: money(row.discount_minor),
    fees: money(row.fee_minor),
    tax: money(row.tax_minor),
    couponCode: row.coupon_code,
    paymentDeadline: iso(row.payment_deadline),
    confirmedAt: isoOrNull(row.confirmed_at),
    seats: seats.rows.map((s) => ({
      seatId: s.seat_id,
      label: s.seat_label,
      category: s.category_name,
      price: money(s.price_minor),
      status: s.status,
    })),
    payments: payments.rows.map((p) => ({
      id: p.id,
      provider: p.provider,
      providerPaymentId: p.provider_payment_id,
      amount: money(p.amount_minor),
      status: p.status,
      failureMessage: p.failure_message,
      createdAt: iso(p.created_at),
      succeededAt: isoOrNull(p.succeeded_at),
    })),
    refunds: refunds.rows.map((r) => ({
      id: r.id,
      paymentId: r.payment_id,
      amount: money(r.amount_minor),
      reason: r.reason,
      status: r.status,
      failureMessage: r.failure_message,
      createdAt: iso(r.created_at),
      succeededAt: isoOrNull(r.succeeded_at),
    })),
    tickets: tickets.rows.map((t) => ({
      id: t.id,
      ticketCode: t.ticket_code,
      seatLabel: t.seat_label,
      status: t.status,
      issuedAt: iso(t.issued_at),
      usedAt: isoOrNull(t.used_at),
      voidedAt: isoOrNull(t.voided_at),
      scans: t.scans as AdminBookingDetail['tickets'][number]['scans'],
    })),
    refundable: refundability(row.status, scope.canManage(row.venue_id)),
  };
  const { rows: audit } = await db.query<{
    created_at: Date;
    action: string;
    actor_email: string | null;
    after: Record<string, unknown> | null;
  }>(
    `SELECT a.created_at, a.action, u.email::text AS actor_email, a.after
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
     WHERE a.entity_type = 'booking' AND a.entity_id = $1
     ORDER BY a.created_at, a.id`,
    [bookingId],
  );
  return { ...detail, timeline: buildTimeline(detail, row.created_at, audit) };
}
