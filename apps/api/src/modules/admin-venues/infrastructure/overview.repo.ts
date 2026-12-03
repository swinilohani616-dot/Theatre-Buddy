import { Inject, Injectable } from '@nestjs/common';
import type { ShowFormat, ShowStatus } from '@theatre-buddy/contracts';
import { type SQL, sql } from 'drizzle-orm';
import { DB } from '../../../platform/database/database.module.js';
import type { Database } from '../../../platform/database/database.js';
import { type OverviewShowRow, SALES_DAYS, type SalesRow } from '../domain/overview.js';
import { venueFilter } from './admin-venues.repo.js';

/** Most shows listed on the overview; a day across every theatre is far below this. */
const MAX_SHOWS = 500;

/**
 * The overview's two aggregate queries. "Today" and the sales days are computed per theatre
 * in its own time zone, so a theatre in another zone is never off by a day.
 */
@Injectable()
export class OverviewRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  private async rows<T>(query: SQL): Promise<T[]> {
    const result = await this.db.execute(query);
    return result.rows as T[];
  }

  async venueCount(venueIds: string[] | null): Promise<number> {
    const [row] = await this.rows<{ n: string }>(
      sql`SELECT count(*) AS n FROM venues v WHERE ${venueFilter(venueIds)}`,
    );
    return Number(row?.n ?? 0);
  }

  /** The most common time zone among the scoped theatres: labels the sales series. */
  async referenceTimeZone(venueIds: string[] | null): Promise<string | null> {
    const [row] = await this.rows<{ timezone: string }>(sql`
      SELECT v.timezone FROM venues v WHERE ${venueFilter(venueIds)}
      GROUP BY v.timezone ORDER BY count(*) DESC, v.timezone LIMIT 1`);
    return row?.timezone ?? null;
  }

  async todaysShows(venueIds: string[] | null): Promise<OverviewShowRow[]> {
    const rows = await this.rows<{
      id: string;
      starts_at: Date;
      status: ShowStatus;
      format: ShowFormat;
      title: string;
      venue_id: string;
      venue_name: string;
      timezone: string;
      hall_id: string;
      hall_name: string;
      capacity: string;
      booked: string;
      held: string;
    }>(sql`
      SELECT s.id, s.starts_at, s.status, s.format, e.title,
             v.id AS venue_id, v.name AS venue_name, v.timezone, h.id AS hall_id, h.name AS hall_name,
             count(ss.seat_id) FILTER (WHERE ss.status <> 'BLOCKED') AS capacity,
             count(ss.seat_id) FILTER (WHERE ss.status = 'BOOKED') AS booked,
             count(ss.seat_id) FILTER (WHERE ss.status = 'HELD' AND ss.held_until > now()) AS held
      FROM shows s
      JOIN halls h ON h.id = s.hall_id
      JOIN venues v ON v.id = h.venue_id
      JOIN events e ON e.id = s.event_id
      LEFT JOIN show_seats ss ON ss.show_id = s.id
      WHERE ${venueFilter(venueIds)}
        AND (s.starts_at AT TIME ZONE v.timezone)::date = (now() AT TIME ZONE v.timezone)::date
      GROUP BY s.id, e.title, v.id, h.id
      ORDER BY s.starts_at, v.name, h.name
      LIMIT ${MAX_SHOWS}`);
    return rows.map((r) => ({
      id: r.id,
      startsAt: new Date(r.starts_at),
      status: r.status,
      format: r.format,
      eventTitle: r.title,
      venueId: r.venue_id,
      venueName: r.venue_name,
      venueTimeZone: r.timezone,
      hallId: r.hall_id,
      hallName: r.hall_name,
      capacity: Number(r.capacity),
      booked: Number(r.booked),
      held: Number(r.held),
    }));
  }

  /** Confirmed bookings of the last 7 local days, grouped by currency and day. */
  async sales(venueIds: string[] | null): Promise<SalesRow[]> {
    const rows = await this.rows<{
      currency: string;
      days_ago: number;
      bookings: string;
      gross: string;
      tickets: string;
    }>(sql`
      WITH confirmed AS (
        SELECT b.currency, b.total_minor,
               (now() AT TIME ZONE v.timezone)::date - (b.confirmed_at AT TIME ZONE v.timezone)::date
                 AS days_ago,
               (SELECT count(*) FROM booking_seats bs
                 WHERE bs.booking_id = b.id AND bs.status = 'ACTIVE') AS tickets
        FROM bookings b
        JOIN shows s ON s.id = b.show_id
        JOIN halls h ON h.id = s.hall_id
        JOIN venues v ON v.id = h.venue_id
        WHERE ${venueFilter(venueIds)}
          AND b.status = 'CONFIRMED'
          -- Index-friendly lower bound; the exact local-day cut is the days_ago filter below.
          AND b.confirmed_at >= now() - make_interval(days => ${SALES_DAYS + 1})
      )
      SELECT currency, days_ago, count(*) AS bookings, sum(total_minor) AS gross,
             sum(tickets) AS tickets
      FROM confirmed
      WHERE days_ago BETWEEN 0 AND ${SALES_DAYS - 1}
      GROUP BY currency, days_ago`);
    return rows.map((r) => ({
      currency: r.currency,
      daysAgo: Number(r.days_ago),
      bookings: Number(r.bookings),
      grossMinor: Number(r.gross),
      tickets: Number(r.tickets),
    }));
  }
}
