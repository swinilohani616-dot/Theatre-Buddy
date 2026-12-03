import type {
  AdminOverview,
  OverviewShow,
  SalesByCurrency,
  SalesFigure,
  ShowFormat,
  ShowStatus,
} from '@theatre-buddy/contracts';

/**
 * Pure assembly of the admin overview (Phase 8A) from two small query results, so the
 * arithmetic (occupancy, totals, the 7-day series) is unit tested without a database.
 *
 * Definitions:
 * - "Today" is the calendar day in each theatre's own time zone.
 * - Capacity is a show's sellable inventory minus blocked (house) seats; shows that are not
 *   on sale yet have no inventory and count towards neither capacity nor seats sold.
 * - Sales are CONFIRMED bookings by the local day they were confirmed: gross is the amount
 *   the customer paid (tickets + fee + tax − discount); refunded or cancelled bookings drop out.
 */

export const SALES_DAYS = 7;

export interface OverviewShowRow {
  id: string;
  startsAt: Date;
  status: ShowStatus;
  format: ShowFormat;
  eventTitle: string;
  venueId: string;
  venueName: string;
  venueTimeZone: string;
  hallId: string;
  hallName: string;
  capacity: number;
  booked: number;
  held: number;
}

export interface SalesRow {
  currency: string;
  /** 0 = today in the theatre's time zone, 6 = six days ago. */
  daysAgo: number;
  bookings: number;
  grossMinor: number;
  tickets: number;
}

/** YYYY-MM-DD of `instant` in a time zone. */
export function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** Calendar arithmetic on YYYY-MM-DD strings (no time zone involved). */
export function minusDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const ratio = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : null);

const zero = (): SalesFigure => ({ grossMinor: 0, bookings: 0, tickets: 0 });

function add(a: SalesFigure, b: SalesFigure): SalesFigure {
  return {
    grossMinor: a.grossMinor + b.grossMinor,
    bookings: a.bookings + b.bookings,
    tickets: a.tickets + b.tickets,
  };
}

export function toOverviewShow(row: OverviewShowRow): OverviewShow {
  return {
    id: row.id,
    startsAt: row.startsAt.toISOString(),
    status: row.status,
    format: row.format,
    eventTitle: row.eventTitle,
    venue: { id: row.venueId, name: row.venueName, timezone: row.venueTimeZone },
    hall: { id: row.hallId, name: row.hallName },
    capacity: row.capacity,
    booked: row.booked,
    held: row.held,
    occupancy: ratio(row.booked, row.capacity),
  };
}

/**
 * Groups sales rows by currency into today, the last 7 days and a 7-entry daily series
 * (oldest first). `today` labels the series; it is the reference theatre's local date.
 */
export function salesSeries(rows: SalesRow[], today: string): SalesByCurrency[] {
  const byCurrency = new Map<string, SalesFigure[]>();
  for (const row of rows) {
    if (row.daysAgo < 0 || row.daysAgo >= SALES_DAYS) continue;
    const days = byCurrency.get(row.currency) ?? Array.from({ length: SALES_DAYS }, zero);
    const index = SALES_DAYS - 1 - row.daysAgo;
    days[index] = add(days[index]!, row);
    byCurrency.set(row.currency, days);
  }
  return [...byCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, days]) => ({
      currency,
      today: days[SALES_DAYS - 1]!,
      last7Days: days.reduce(add, zero()),
      days: days.map((figure, i) => ({ ...figure, date: minusDays(today, SALES_DAYS - 1 - i) })),
    }));
}

export function buildOverview(input: {
  now: Date;
  today: string;
  allTheatres: boolean;
  venueCount: number;
  shows: OverviewShowRow[];
  sales: SalesRow[];
}): AdminOverview {
  const live = input.shows.filter((s) => s.status !== 'CANCELLED');
  const seatsSold = live.reduce((sum, s) => sum + s.booked, 0);
  const capacity = live.reduce((sum, s) => sum + s.capacity, 0);
  return {
    generatedAt: input.now.toISOString(),
    scope: { allTheatres: input.allTheatres, venueCount: input.venueCount },
    today: {
      shows: input.shows.length,
      onSale: input.shows.filter((s) => s.status === 'ON_SALE').length,
      cancelled: input.shows.length - live.length,
      seatsSold,
      capacity,
      occupancy: ratio(seatsSold, capacity),
    },
    shows: input.shows.map(toOverviewShow),
    sales: salesSeries(input.sales, input.today),
  };
}
