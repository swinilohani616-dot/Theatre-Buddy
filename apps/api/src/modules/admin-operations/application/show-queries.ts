import type {
  AdminShowDetail,
  AdminShowListItem,
  AdminShowPage,
  AdminShowsQuery,
  ShowCancellation,
} from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';
import type { Queryable } from '../../bookings/infrastructure/bookings.repo.js';
import { decodeCursor, encodeCursor, iso, isoOrNull } from '../infrastructure/cursor.js';
import type { VenueScope } from './venue-scope.js';

interface ShowRow {
  id: string;
  starts_at: Date;
  ends_at: Date;
  status: AdminShowListItem['status'];
  format: AdminShowListItem['format'];
  layout_id: string | null;
  event_id: string;
  event_title: string;
  hall_id: string;
  hall_name: string;
  venue_id: string;
  venue_name: string;
  timezone: string;
  currency: string;
  prices: AdminShowListItem['prices'];
  seats: { total: number; available: number; held: number; booked: number; blocked: number };
  confirmed: number;
}

/**
 * One row per show with its prices, live seat counts (a lapsed hold counts as available,
 * docs/07 §1) and confirmed bookings. `$1` is the venue scope (NULL = all venues).
 */
const SHOW_SELECT = `
  SELECT s.id, s.starts_at, s.ends_at, s.status::text AS status, s.format::text AS format,
         coalesce(s.layout_id, h.active_layout_id) AS layout_id,
         e.id AS event_id, e.title AS event_title, h.id AS hall_id, h.name AS hall_name,
         v.id AS venue_id, v.name AS venue_name, v.timezone, v.currency,
         coalesce((SELECT json_agg(json_build_object('categoryId', p.category_id,
                                                     'amountMinor', p.price_minor)
                                   ORDER BY p.category_id)
                   FROM show_category_prices p WHERE p.show_id = s.id), '[]') AS prices,
         (SELECT json_build_object(
                   'total', count(*),
                   'available', count(*) FILTER (WHERE ss.status = 'AVAILABLE'
                                   OR (ss.status = 'HELD' AND ss.held_until <= now())),
                   'held', count(*) FILTER (WHERE ss.status = 'HELD' AND ss.held_until > now()),
                   'booked', count(*) FILTER (WHERE ss.status = 'BOOKED'),
                   'blocked', count(*) FILTER (WHERE ss.status = 'BLOCKED'))
          FROM show_seats ss WHERE ss.show_id = s.id) AS seats,
         (SELECT count(*)::int FROM bookings b
          WHERE b.show_id = s.id AND b.status = 'CONFIRMED') AS confirmed
  FROM shows s
  JOIN events e ON e.id = s.event_id
  JOIN halls h ON h.id = s.hall_id
  JOIN venues v ON v.id = h.venue_id
  WHERE ($1::uuid[] IS NULL OR v.id = ANY($1::uuid[]))`;

function toListItem(
  row: ShowRow,
  scope: VenueScope,
  cancellation: ShowCancellation | null,
): AdminShowListItem {
  return {
    id: row.id,
    startsAt: iso(row.starts_at),
    endsAt: iso(row.ends_at),
    status: row.status,
    format: row.format,
    event: { id: row.event_id, title: row.event_title },
    hall: { id: row.hall_id, name: row.hall_name },
    venue: { id: row.venue_id, name: row.venue_name, timezone: row.timezone },
    currency: row.currency,
    prices: row.prices.map((p) => ({
      categoryId: p.categoryId,
      amountMinor: Number(p.amountMinor),
    })),
    seats: row.seats.total > 0 ? row.seats : null,
    confirmedBookings: row.confirmed,
    canManage: scope.canManage(row.venue_id),
    cancellation,
  };
}

/**
 * GET /admin/shows: filtered by theatre, hall, film, local date and status, in start order
 * with keyset paging. Without a date, shows that ended more than a day ago are left out.
 */
export async function listShows(
  db: Queryable,
  scope: VenueScope,
  query: AdminShowsQuery,
): Promise<AdminShowPage> {
  const after = decodeCursor(query.cursor);
  const { rows } = await db.query<ShowRow>(
    `${SHOW_SELECT}
       AND ($2::uuid IS NULL OR v.id = $2::uuid)
       AND ($3::uuid IS NULL OR h.id = $3::uuid)
       AND ($4::uuid IS NULL OR e.id = $4::uuid)
       AND ($5::text IS NULL OR s.status::text = $5::text)
       AND (CASE WHEN $6::date IS NULL THEN s.ends_at > now() - interval '1 day'
                 ELSE (s.starts_at AT TIME ZONE v.timezone)::date = $6::date END)
       AND ($7::timestamptz IS NULL OR (s.starts_at, s.id) > ($7::timestamptz, $8::uuid))
     ORDER BY s.starts_at, s.id
     LIMIT $9`,
    [
      scope.venueIds,
      query.venueId ?? null,
      query.hallId ?? null,
      query.eventId ?? null,
      query.status ?? null,
      query.date ?? null,
      after?.at ?? null,
      after?.id ?? null,
      query.limit + 1,
    ],
  );
  const page = rows.slice(0, query.limit);
  const cancellations = await cancellationProgress(
    db,
    page.filter((r) => r.status === 'CANCELLED').map((r) => r.id),
  );
  const last = page[page.length - 1];
  return {
    items: page.map((row) => toListItem(row, scope, cancellations.get(row.id) ?? null)),
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.starts_at, last.id) : null,
  };
}

/** GET /admin/shows/{id}: the list item plus the layout and the theatre's seat categories. */
export async function getShow(
  db: Queryable,
  scope: VenueScope,
  showId: string,
): Promise<AdminShowDetail> {
  const { rows } = await db.query<ShowRow>(`${SHOW_SELECT} AND s.id = $2`, [null, showId]);
  const row = rows[0];
  if (!row) throw new DomainError('NOT_FOUND', { detail: 'Show not found.' });
  scope.assertCanView(row.venue_id);
  const { rows: categories } = await db.query<{
    id: string;
    code: string;
    name: string;
    color_hex: string;
  }>(
    `SELECT id, code, name, color_hex FROM seat_categories WHERE venue_id = $1
     ORDER BY sort_order, name`,
    [row.venue_id],
  );
  const cancellation = (await cancellationProgress(db, [showId])).get(showId) ?? null;
  return {
    ...toListItem(row, scope, cancellation),
    layoutId: row.layout_id,
    categories: categories.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      colorHex: c.color_hex,
    })),
  };
}

/** Venue of a show, for authorization; NOT_FOUND when the show does not exist. */
export async function showVenue(
  db: Queryable,
  showId: string,
): Promise<{ venueId: string; status: string }> {
  const { rows } = await db.query<{ venue_id: string; status: string }>(
    `SELECT h.venue_id, s.status::text AS status
     FROM shows s JOIN halls h ON h.id = s.hall_id WHERE s.id = $1`,
    [showId],
  );
  if (!rows[0]) throw new DomainError('NOT_FOUND', { detail: 'Show not found.' });
  return { venueId: rows[0].venue_id, status: rows[0].status };
}

/** Mass-refund progress of cancelled shows (docs/04 §11), keyed by show id. */
export async function cancellationProgress(
  db: Queryable,
  showIds: readonly string[],
): Promise<Map<string, ShowCancellation>> {
  if (showIds.length === 0) return new Map();
  const { rows } = await db.query<{
    show_id: string;
    status: ShowCancellation['status'];
    reason: string;
    notify_customers: boolean;
    requested_at: Date;
    completed_at: Date | null;
    bookings_processed: number;
    holds_released: number;
    last_error: string | null;
    remaining: number;
    succeeded: number;
    pending: number;
    failed: number;
  }>(
    `SELECT c.show_id, c.status::text AS status, c.reason, c.notify_customers, c.requested_at,
            c.completed_at, c.bookings_processed, c.holds_released, c.last_error,
            (SELECT count(*)::int FROM bookings b
             WHERE b.show_id = c.show_id AND b.status = 'CONFIRMED') AS remaining,
            count(r.id) FILTER (WHERE r.status = 'SUCCEEDED')::int AS succeeded,
            count(r.id) FILTER (WHERE r.status IN ('PENDING', 'SUBMITTED'))::int AS pending,
            count(r.id) FILTER (WHERE r.status = 'FAILED')::int AS failed
     FROM show_cancellations c
     LEFT JOIN bookings b ON b.show_id = c.show_id
     LEFT JOIN refunds r ON r.booking_id = b.id AND r.reason = 'SHOW_CANCELLED'
     WHERE c.show_id = ANY($1::uuid[])
     GROUP BY c.show_id`,
    [showIds],
  );
  return new Map(
    rows.map((r) => [
      r.show_id,
      {
        status: r.status,
        reason: r.reason,
        notifyCustomers: r.notify_customers,
        requestedAt: iso(r.requested_at),
        completedAt: isoOrNull(r.completed_at),
        bookingsProcessed: r.bookings_processed,
        bookingsRemaining: r.remaining,
        holdsReleased: r.holds_released,
        refunds: { succeeded: r.succeeded, pending: r.pending, failed: r.failed },
        lastError: r.last_error,
      },
    ]),
  );
}
