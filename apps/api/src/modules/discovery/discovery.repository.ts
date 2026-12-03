import { Inject, Injectable } from '@nestjs/common';
import type {
  Amenity,
  City,
  EventListQuery,
  EventSummary,
  HallSummary,
  Money,
  SeatCategory,
  ShowFormat,
  ShowStatus,
  VenueListQuery,
  VenueSummary,
} from '@theatre-buddy/contracts';
import { type SQL, sql } from 'drizzle-orm';
import { DB } from '../../platform/database/database.module.js';
import type { Database } from '../../platform/database/database.js';
import { toPrefixTsQuery, TYPO_SIMILARITY_THRESHOLD } from './search-query.js';

/**
 * Read-only discovery queries (docs/04 §4). Only public data is visible: ACTIVE theatres
 * and halls, PUBLISHED movies, and ON_SALE shows that have not started yet.
 * Dates are calendar days in each theatre's own time zone.
 */

interface VenueRow {
  id: string;
  slug: string;
  name: string;
  venue_type: VenueSummary['venueType'];
  city_id: string;
  city_name: string;
  address_line1: string;
  address_line2: string | null;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  currency: string;
  amenities: string;
  image_url: string | null;
  description: string | null;
}

interface EventRow {
  id: string;
  slug: string;
  event_type: EventSummary['eventType'];
  title: string;
  duration_minutes: number;
  language: string;
  certification: string | null;
  genres: string[];
  poster_url: string | null;
  release_date: string | null;
  synopsis: string;
}

export interface ShowRow {
  id: string;
  /** ISO-8601 UTC strings, formatted in SQL (see `iso`). */
  starts_at: string;
  ends_at: string;
  format: ShowFormat;
  status: ShowStatus;
  hall_id: string;
  hall_name: string;
  event_id: string;
  venue_id: string;
  venue_slug: string;
  venue_name: string;
  venue_timezone: string;
  venue_address_line1: string;
  venue_address_line2: string | null;
  venue_postal_code: string;
  venue_amenities: string;
  city_id: string;
  city_name: string;
  price_from: string | null;
  currency: string;
  /** Counts from `show_seats` (bigint, returned as text by the driver). */
  seats_available: string;
  seats_total: string;
}

/** Postgres returns enum arrays as `{A,B}` text through raw queries. */
export function parsePgArray(value: string | string[]): string[] {
  if (Array.isArray(value)) return value;
  const inner = value.replace(/^\{|\}$/g, '');
  return inner === '' ? [] : inner.split(',').map((item) => item.replace(/^"|"$/g, ''));
}

/**
 * Formats a timestamptz as ISO-8601 UTC in SQL, so results do not depend on the driver's
 * type parsers (raw queries return driver-formatted strings, not Date objects).
 */
const iso = (column: SQL) =>
  sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** Event columns with the date rendered as plain `YYYY-MM-DD` text. */
const EVENT_COLUMNS = sql.raw(
  `e.id, e.slug, e.event_type, e.title, e.duration_minutes, e.language, e.certification,
   e.genres, e.poster_url, e.release_date::text AS release_date, e.synopsis`,
);

/** A show is publicly bookable: on sale, upcoming, in an active hall of an active theatre. */
const BOOKABLE_SHOW = sql`s.status = 'ON_SALE' AND s.starts_at > now() AND h.status = 'ACTIVE'`;

/** `s.starts_at` falls on `date` in the theatre's time zone (or today there, when null). */
function onLocalDate(date: string | undefined): SQL {
  return date
    ? sql`(s.starts_at AT TIME ZONE v.timezone)::date = ${date}::date`
    : sql`(s.starts_at AT TIME ZONE v.timezone)::date = (now() AT TIME ZONE v.timezone)::date`;
}

function textMatch(q: string | undefined, vector: SQL, name: SQL): { where: SQL; score: SQL } {
  if (!q) return { where: sql`true`, score: sql`0` };
  const prefix = toPrefixTsQuery(q);
  const tsMatch = prefix ? sql`${vector} @@ to_tsquery('simple', ${prefix})` : sql`false`;
  const tsRank = prefix ? sql`ts_rank(${vector}, to_tsquery('simple', ${prefix}))` : sql`0`;
  return {
    where: sql`(${tsMatch} OR word_similarity(${q}, ${name}) >= ${TYPO_SIMILARITY_THRESHOLD})`,
    score: sql`greatest(${tsRank}, word_similarity(${q}, ${name}))`,
  };
}

const and = (parts: SQL[]): SQL => sql.join(parts, sql` AND `);

@Injectable()
export class DiscoveryRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  private async rows<T>(query: SQL): Promise<T[]> {
    const result = await this.db.execute(query);
    return result.rows as T[];
  }

  async listCities(): Promise<City[]> {
    const rows = await this.rows<{
      id: string;
      slug: string;
      name: string;
      region: string;
      country_code: string;
      timezone: string;
    }>(sql`
      SELECT c.* FROM cities c
      WHERE EXISTS (SELECT 1 FROM venues v WHERE v.city_id = c.id AND v.status = 'ACTIVE')
      ORDER BY c.name`);
    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      region: r.region,
      countryCode: r.country_code,
      timezone: r.timezone,
    }));
  }

  async cityTimezone(cityId: string): Promise<string | undefined> {
    const [row] = await this.rows<{ timezone: string }>(
      sql`SELECT timezone FROM cities WHERE id = ${cityId}`,
    );
    return row?.timezone;
  }

  // Venues ------------------------------------------------------------------------

  async listVenues(query: VenueListQuery, offset: number): Promise<VenueSummary[]> {
    const conditions: SQL[] = [sql`v.status = 'ACTIVE'`];
    if (query.cityId) conditions.push(sql`v.city_id = ${query.cityId}`);
    if (query.amenities?.length) {
      conditions.push(sql`v.amenities @> ${`{${query.amenities.join(',')}}`}::venue_amenity[]`);
    }
    if (query.eventId || query.date) {
      const showConditions = [BOOKABLE_SHOW];
      if (query.eventId) showConditions.push(sql`s.event_id = ${query.eventId}`);
      if (query.date) showConditions.push(onLocalDate(query.date));
      conditions.push(sql`EXISTS (
        SELECT 1 FROM shows s JOIN halls h ON h.id = s.hall_id
        WHERE h.venue_id = v.id AND ${and(showConditions)})`);
    }
    const text = textMatch(query.q, sql`v.search_vector`, sql`v.name`);
    conditions.push(text.where);

    const rows = await this.rows<VenueRow>(sql`
      SELECT v.*, c.name AS city_name, ${text.score} AS score
      FROM venues v JOIN cities c ON c.id = v.city_id
      WHERE ${and(conditions)}
      ORDER BY score DESC, v.name, v.id
      LIMIT ${query.limit + 1} OFFSET ${offset}`);
    return this.hydrateVenues(rows);
  }

  async findVenue(
    idOrSlug: string,
    byId: boolean,
  ): Promise<(VenueRow & { categories: SeatCategory[] }) | undefined> {
    const [row] = await this.rows<VenueRow>(sql`
      SELECT v.*, c.name AS city_name FROM venues v JOIN cities c ON c.id = v.city_id
      WHERE v.status = 'ACTIVE' AND ${byId ? sql`v.id = ${idOrSlug}` : sql`v.slug = ${idOrSlug}`}`);
    if (!row) return undefined;
    const categories = await this.rows<{
      id: string;
      code: string;
      name: string;
      color_hex: string;
    }>(sql`
      SELECT id, code, name, color_hex FROM seat_categories WHERE venue_id = ${row.id} ORDER BY sort_order, name`);
    return {
      ...row,
      categories: categories.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        colorHex: c.color_hex,
      })),
    };
  }

  /** Adds halls and "from" prices to venue rows with two batched queries (no N+1). */
  async hydrateVenues(rows: VenueRow[]): Promise<VenueSummary[]> {
    if (rows.length === 0) return [];
    const ids = sql.join(
      rows.map((r) => sql`${r.id}`),
      sql`, `,
    );
    const halls = await this.rows<{
      id: string;
      venue_id: string;
      name: string;
      formats: string;
    }>(sql`
      SELECT id, venue_id, name, formats FROM halls
      WHERE venue_id IN (${ids}) AND status = 'ACTIVE' ORDER BY name`);
    const prices = await this.rows<{ venue_id: string; price_from: string; currency: string }>(sql`
      SELECT h.venue_id, min(p.price_minor) AS price_from, min(p.currency) AS currency
      FROM shows s
      JOIN halls h ON h.id = s.hall_id
      JOIN show_category_prices p ON p.show_id = s.id
      WHERE h.venue_id IN (${ids}) AND ${BOOKABLE_SHOW}
      GROUP BY h.venue_id`);

    const hallsByVenue = new Map<string, HallSummary[]>();
    for (const hall of halls) {
      const list = hallsByVenue.get(hall.venue_id) ?? [];
      list.push({
        id: hall.id,
        name: hall.name,
        formats: parsePgArray(hall.formats) as ShowFormat[],
      });
      hallsByVenue.set(hall.venue_id, list);
    }
    const priceByVenue = new Map<string, Money>(
      prices.map((p) => [p.venue_id, { amountMinor: Number(p.price_from), currency: p.currency }]),
    );

    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      venueType: r.venue_type,
      city: { id: r.city_id, name: r.city_name },
      address: { line1: r.address_line1, line2: r.address_line2, postalCode: r.postal_code },
      location:
        r.latitude !== null && r.longitude !== null ? { lat: r.latitude, lng: r.longitude } : null,
      timezone: r.timezone,
      amenities: parsePgArray(r.amenities) as Amenity[],
      imageUrl: r.image_url,
      halls: hallsByVenue.get(r.id) ?? [],
      priceFrom: priceByVenue.get(r.id) ?? null,
    }));
  }

  // Events ------------------------------------------------------------------------------

  async listEvents(query: EventListQuery, offset: number): Promise<EventSummary[]> {
    const conditions: SQL[] = [sql`e.status = 'PUBLISHED'`];
    if (query.type) conditions.push(sql`e.event_type = ${query.type}`);
    if (query.language) conditions.push(sql`lower(e.language) = lower(${query.language})`);
    if (query.genre) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM unnest(e.genres) g WHERE lower(g) = lower(${query.genre}))`,
      );
    }
    // "Now showing": only movies with something bookable, optionally on a date / in a city / in a format.
    const showConditions = [BOOKABLE_SHOW, sql`v.status = 'ACTIVE'`];
    if (query.cityId) showConditions.push(sql`v.city_id = ${query.cityId}`);
    if (query.date) showConditions.push(onLocalDate(query.date));
    if (query.format) showConditions.push(sql`s.format = ${query.format}`);
    conditions.push(sql`EXISTS (
      SELECT 1 FROM shows s JOIN halls h ON h.id = s.hall_id JOIN venues v ON v.id = h.venue_id
      WHERE s.event_id = e.id AND ${and(showConditions)})`);
    const text = textMatch(query.q, sql`e.search_vector`, sql`e.title`);
    conditions.push(text.where);

    const rows = await this.rows<EventRow>(sql`
      SELECT ${EVENT_COLUMNS}, ${text.score} AS score FROM events e
      WHERE ${and(conditions)}
      ORDER BY score DESC, e.release_date DESC NULLS LAST, e.title, e.id
      LIMIT ${query.limit + 1} OFFSET ${offset}`);
    return rows.map(toEventSummary);
  }

  async findEvent(
    idOrSlug: string,
    byId: boolean,
  ): Promise<(EventSummary & { synopsis: string; formats: ShowFormat[] }) | undefined> {
    const [row] = await this.rows<EventRow>(sql`
      SELECT ${EVENT_COLUMNS} FROM events e
      WHERE e.status = 'PUBLISHED' AND ${byId ? sql`e.id = ${idOrSlug}` : sql`e.slug = ${idOrSlug}`}`);
    if (!row) return undefined;
    const formats = await this.rows<{ format: ShowFormat }>(sql`
      SELECT DISTINCT s.format FROM shows s JOIN halls h ON h.id = s.hall_id
      WHERE s.event_id = ${row.id} AND ${BOOKABLE_SHOW} ORDER BY s.format`);
    return {
      ...toEventSummary(row),
      synopsis: row.synopsis,
      formats: formats.map((f) => f.format),
    };
  }

  async findEventsByIds(ids: string[]): Promise<EventSummary[]> {
    if (ids.length === 0) return [];
    const rows = await this.rows<EventRow>(sql`
      SELECT ${EVENT_COLUMNS} FROM events e
      WHERE e.id IN (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`);
    return rows.map(toEventSummary);
  }

  // Shows --------------------------------------------------------------------------------

  /**
   * Bookable shows matching the filters, each with its cheapest category price and seat
   * availability. Availability is one lateral aggregate per show over the `show_seats`
   * primary key (show_id, seat_id), inside the same statement: no N+1.
   */
  async listShows(filter: {
    eventId?: string;
    venueId?: string;
    cityId?: string;
    date: string;
  }): Promise<ShowRow[]> {
    const conditions: SQL[] = [
      BOOKABLE_SHOW,
      sql`v.status = 'ACTIVE'`,
      sql`e.status = 'PUBLISHED'`,
      onLocalDate(filter.date),
    ];
    if (filter.eventId) conditions.push(sql`s.event_id = ${filter.eventId}`);
    if (filter.venueId) conditions.push(sql`v.id = ${filter.venueId}`);
    if (filter.cityId) conditions.push(sql`v.city_id = ${filter.cityId}`);
    return this.rows<ShowRow>(sql`
      SELECT s.id, ${iso(sql`s.starts_at`)} AS starts_at, ${iso(sql`s.ends_at`)} AS ends_at,
             s.format, s.status, s.event_id,
             h.id AS hall_id, h.name AS hall_name, v.currency,
             v.id AS venue_id, v.slug AS venue_slug, v.name AS venue_name, v.timezone AS venue_timezone,
             v.address_line1 AS venue_address_line1, v.address_line2 AS venue_address_line2,
             v.postal_code AS venue_postal_code, v.amenities AS venue_amenities,
             c.id AS city_id, c.name AS city_name,
             (SELECT min(p.price_minor) FROM show_category_prices p WHERE p.show_id = s.id) AS price_from,
             seats.seats_available, seats.seats_total
      FROM shows s
      JOIN halls h ON h.id = s.hall_id
      JOIN venues v ON v.id = h.venue_id
      JOIN cities c ON c.id = v.city_id
      JOIN events e ON e.id = s.event_id
      CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE ss.status = 'AVAILABLE') AS seats_available,
               count(*) FILTER (WHERE ss.status <> 'BLOCKED') AS seats_total
        FROM show_seats ss WHERE ss.show_id = s.id
      ) seats
      WHERE ${and(conditions)}
      ORDER BY v.name, s.starts_at, h.name`);
  }

  /** A show page is public once sales open; scheduled (unannounced) shows stay hidden. */
  async findShow(showId: string) {
    const [row] = await this.rows<{
      id: string;
      status: ShowStatus;
      starts_at: string;
      ends_at: string;
      sales_open: boolean;
      layout_id: string | null;
      format: ShowFormat;
      event_id: string;
      hall_id: string;
      hall_name: string;
      venue_id: string;
      venue_slug: string;
      venue_name: string;
      timezone: string;
      currency: string;
      city_id: string;
      city_name: string;
    }>(sql`
      SELECT s.id, s.status, ${iso(sql`s.starts_at`)} AS starts_at, ${iso(sql`s.ends_at`)} AS ends_at,
             (s.status = 'ON_SALE' AND s.starts_at > now()) AS sales_open, s.layout_id, s.format, s.event_id,
             h.id AS hall_id, h.name AS hall_name,
             v.id AS venue_id, v.slug AS venue_slug, v.name AS venue_name, v.timezone, v.currency,
             c.id AS city_id, c.name AS city_name
      FROM shows s
      JOIN halls h ON h.id = s.hall_id
      JOIN venues v ON v.id = h.venue_id
      JOIN cities c ON c.id = v.city_id
      JOIN events e ON e.id = s.event_id
      WHERE s.id = ${showId} AND s.status <> 'SCHEDULED'
        AND v.status = 'ACTIVE' AND e.status = 'PUBLISHED'`);
    if (!row) return undefined;
    const prices = await this.rows<{
      id: string;
      code: string;
      name: string;
      color_hex: string;
      price_minor: string;
      currency: string;
    }>(sql`
      SELECT c.id, c.code, c.name, c.color_hex, p.price_minor, p.currency
      FROM show_category_prices p JOIN seat_categories c ON c.id = p.category_id
      WHERE p.show_id = ${showId} ORDER BY c.sort_order, c.name`);
    return { row, prices };
  }
}

export function toEventSummary(r: EventRow): EventSummary {
  return {
    id: r.id,
    slug: r.slug,
    eventType: r.event_type,
    title: r.title,
    durationMinutes: r.duration_minutes,
    language: r.language,
    certification: r.certification,
    genres: parsePgArray(r.genres),
    posterUrl: r.poster_url,
    releaseDate: r.release_date,
  };
}
