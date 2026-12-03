import type { BookingStatus } from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { TxClient } from '../../reservations/index.js';
import { nextBookingStatus, type BookingEvent } from '../domain/booking-state-machine.js';
import { generateBookingRef } from '../domain/booking-ref.js';
import type { PriceBreakdown } from '../domain/pricing.js';

/**
 * SQL for bookings (docs/03 §6). Every function runs on a client inside a transaction.
 * Lock order across the checkout flow: payment row → booking row → hold row → seat rows
 * (seat_id order) → coupon row → show row (version bump, last).
 */

/** Anything that can run a query: a pool or a transaction client. */
export type Queryable = Pick<TxClient, 'query'>;

export interface BookingRow {
  id: string;
  bookingRef: string;
  showId: string;
  holdId: string;
  userId: string;
  contactEmail: string;
  status: BookingStatus;
  subtotalMinor: number;
  discountMinor: number;
  feeMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  couponId: string | null;
  paymentDeadline: Date;
  /** `payment_deadline <= now()` by the database clock. */
  deadlinePassed: boolean;
  version: number;
}

const BOOKING_COLUMNS = `id, booking_ref, show_id, hold_id, user_id, contact_email, status::text AS status,
  subtotal_minor, discount_minor, fee_minor, tax_minor, total_minor, currency, coupon_id,
  payment_deadline, payment_deadline <= now() AS deadline_passed, version`;

interface RawBooking {
  id: string;
  booking_ref: string;
  show_id: string;
  hold_id: string;
  user_id: string;
  contact_email: string;
  status: BookingStatus;
  subtotal_minor: string;
  discount_minor: string;
  fee_minor: string;
  tax_minor: string;
  total_minor: string;
  currency: string;
  coupon_id: string | null;
  payment_deadline: Date;
  deadline_passed: boolean;
  version: number;
}

const toBooking = (r: RawBooking): BookingRow => ({
  id: r.id,
  bookingRef: r.booking_ref,
  showId: r.show_id,
  holdId: r.hold_id,
  userId: r.user_id,
  contactEmail: r.contact_email,
  status: r.status,
  subtotalMinor: Number(r.subtotal_minor),
  discountMinor: Number(r.discount_minor),
  feeMinor: Number(r.fee_minor),
  taxMinor: Number(r.tax_minor),
  totalMinor: Number(r.total_minor),
  currency: r.currency,
  couponId: r.coupon_id,
  paymentDeadline: r.payment_deadline,
  deadlinePassed: r.deadline_passed,
  version: r.version,
});

export async function lockBooking(
  client: TxClient,
  bookingId: string,
): Promise<BookingRow | undefined> {
  const { rows } = await client.query<RawBooking>(
    `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = $1 FOR UPDATE`,
    [bookingId],
  );
  return rows[0] && toBooking(rows[0]);
}

export async function findBooking(
  db: Queryable,
  bookingId: string,
): Promise<BookingRow | undefined> {
  const { rows } = await db.query<RawBooking>(
    `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = $1`,
    [bookingId],
  );
  return rows[0] && toBooking(rows[0]);
}

/** Another customer's booking is reported as not found, so ids cannot be probed (docs/08 §4.10). */
export function assertBookingOwner(
  booking: BookingRow | undefined,
  userId: string,
): asserts booking is BookingRow {
  if (!booking || booking.userId !== userId) {
    throw new DomainError('NOT_FOUND', { detail: 'Booking not found.' });
  }
}

/** The booking id created from a hold, if any (one hold converts at most once). */
export async function bookingIdForHold(db: Queryable, holdId: string): Promise<string | undefined> {
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM bookings WHERE hold_id = $1`, [
    holdId,
  ]);
  return rows[0]?.id;
}

export interface NewBooking {
  showId: string;
  holdId: string;
  userId: string;
  contactEmail: string;
  contactPhone: string | null;
  price: PriceBreakdown;
  couponId: string | null;
  paymentDeadline: Date;
}

/**
 * Inserts a PENDING_PAYMENT booking with a fresh human-friendly reference. A reference
 * collision (`ON CONFLICT (booking_ref) DO NOTHING` returns no row) simply draws again.
 */
export async function insertBooking(client: TxClient, input: NewBooking): Promise<BookingRow> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { rows } = await client.query<RawBooking>(
      `INSERT INTO bookings (booking_ref, show_id, hold_id, user_id, contact_email, contact_phone,
         subtotal_minor, discount_minor, fee_minor, tax_minor, total_minor, currency, coupon_id,
         payment_deadline)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (booking_ref) DO NOTHING
       RETURNING ${BOOKING_COLUMNS}`,
      [
        generateBookingRef(),
        input.showId,
        input.holdId,
        input.userId,
        input.contactEmail,
        input.contactPhone,
        input.price.subtotalMinor,
        input.price.discountMinor,
        input.price.feeMinor,
        input.price.taxMinor,
        input.price.totalMinor,
        input.price.currency,
        input.couponId,
        input.paymentDeadline,
      ],
    );
    if (rows[0]) return toBooking(rows[0]);
  }
  throw new Error('Could not generate a unique booking reference');
}

/** Snapshot of every seat with its price and discount share (docs/03 §9). */
export async function insertBookingSeats(
  client: TxClient,
  booking: { id: string; showId: string },
  lines: ReadonlyArray<{
    seatId: string;
    categoryId: string;
    label: string;
    category: string;
    priceMinor: number;
    discountMinor: number;
  }>,
): Promise<void> {
  await client.query(
    `INSERT INTO booking_seats (booking_id, show_id, seat_id, category_id, seat_label,
       category_name, price_minor, discount_minor)
     SELECT $1, $2, l.seat_id, l.category_id, l.label, l.category, l.price, l.discount
     FROM jsonb_to_recordset($3::jsonb) AS l(seat_id uuid, category_id uuid, label text,
       category text, price bigint, discount bigint)`,
    [
      booking.id,
      booking.showId,
      JSON.stringify(
        lines.map((l) => ({
          seat_id: l.seatId,
          category_id: l.categoryId,
          label: l.label,
          category: l.category,
          price: l.priceMinor,
          discount: l.discountMinor,
        })),
      ),
    ],
  );
}

/**
 * Applies a state-machine transition with the optimistic check from docs/07 §3.3. The caller
 * holds the booking's row lock, so the check cannot fail unless the caller's copy is stale,
 * which is a programming error. Timestamps follow the target state.
 */
export async function transitionBooking(
  client: TxClient,
  booking: BookingRow,
  event: BookingEvent,
): Promise<BookingRow> {
  const to = nextBookingStatus(booking.status, event);
  const { rows } = await client.query<RawBooking>(
    `UPDATE bookings
     SET status = $3::booking_status, version = version + 1,
         confirmed_at = CASE WHEN $3::text = 'CONFIRMED' THEN now() ELSE confirmed_at END,
         cancelled_at = CASE WHEN $3::text IN ('CANCELLED', 'REFUND_PENDING')
                             AND cancelled_at IS NULL
                             AND $4::text IN ('CUSTOMER_CANCELLED', 'CUSTOMER_CANCELLED_UNPAID',
                                              'SHOW_CANCELLED', 'ADMIN_REFUNDED')
                             THEN now() ELSE cancelled_at END,
         expired_at = CASE WHEN $3::text = 'EXPIRED' THEN now() ELSE expired_at END
     WHERE id = $1 AND status = $2::booking_status AND version = $5
     RETURNING ${BOOKING_COLUMNS}`,
    [booking.id, booking.status, to, event, booking.version],
  );
  if (!rows[0]) {
    throw new Error(`Booking ${booking.id} changed concurrently (expected ${booking.status})`);
  }
  return toBooking(rows[0]);
}

/** The booking's seats as recorded at checkout. */
export async function bookingSeatRows(
  db: Queryable,
  bookingId: string,
): Promise<{ id: string; seatId: string; label: string; status: 'ACTIVE' | 'RELEASED' }[]> {
  const { rows } = await db.query<{
    id: string;
    seat_id: string;
    seat_label: string;
    status: 'ACTIVE' | 'RELEASED';
  }>(
    `SELECT id, seat_id, seat_label, status::text AS status FROM booking_seats
     WHERE booking_id = $1 ORDER BY seat_id`,
    [bookingId],
  );
  return rows.map((r) => ({ id: r.id, seatId: r.seat_id, label: r.seat_label, status: r.status }));
}

export async function setBookingSeatsStatus(
  client: TxClient,
  bookingId: string,
  status: 'ACTIVE' | 'RELEASED',
): Promise<void> {
  await client.query(
    `UPDATE booking_seats SET status = $2 WHERE booking_id = $1 AND status <> $2`,
    [bookingId, status],
  );
}

/**
 * Seats of this booking that another booking currently lists as ACTIVE (the partial unique
 * index would reject re-activating them).
 */
export async function seatsActiveElsewhere(
  client: TxClient,
  booking: { id: string; showId: string },
  seatIds: readonly string[],
): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM booking_seats
     WHERE show_id = $1 AND seat_id = ANY($2::uuid[]) AND status = 'ACTIVE' AND booking_id <> $3`,
    [booking.showId, seatIds, booking.id],
  );
  return rows[0]!.n;
}

/** Writes an outbox event in the caller's transaction (docs/07 §9). */
export async function insertOutboxEvent(
  client: TxClient,
  aggregateType: 'booking' | 'payment' | 'refund',
  aggregateId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await client.query(
    `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [aggregateType, aggregateId, eventType, JSON.stringify(payload)],
  );
}

/** Convenience: the outbox event describing a booking's new status. */
export function publishBookingStatus(
  client: TxClient,
  booking: BookingRow,
  eventType: string,
): Promise<void> {
  return insertOutboxEvent(client, 'booking', booking.id, eventType, {
    bookingId: booking.id,
    showId: booking.showId,
    status: booking.status,
  });
}
