import { Injectable } from '@nestjs/common';
import type {
  Amenity,
  City,
  EventDetail,
  EventListQuery,
  EventShowsResponse,
  EventSummary,
  Page,
  SearchQuery,
  SearchResponse,
  ShowDetail,
  Showtime,
  ShowsByDateQuery,
  VenueDetail,
  VenueListQuery,
  VenueShowsResponse,
  VenueSummary,
} from '@theatre-buddy/contracts';
import { DomainError } from '../../platform/http/domain-error.js';
import { DiscoveryRepository, parsePgArray, type ShowRow } from './discovery.repository.js';
import { decodeCursor, encodeCursor, isUuid } from './search-query.js';

/** Today's calendar date (YYYY-MM-DD) in an IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function toShowtime(row: ShowRow): Showtime {
  return {
    id: row.id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    format: row.format,
    status: row.status,
    hall: { id: row.hall_id, name: row.hall_name },
    priceFrom:
      row.price_from === null
        ? null
        : { amountMinor: Number(row.price_from), currency: row.currency },
    seatsAvailable: Number(row.seats_available),
    seatsTotal: Number(row.seats_total),
  };
}

function page<T>(rows: T[], limit: number, offset: number): Page<T> {
  const hasMore = rows.length > limit;
  return {
    items: hasMore ? rows.slice(0, limit) : rows,
    nextCursor: hasMore ? encodeCursor(offset + limit) : null,
  };
}

@Injectable()
export class DiscoveryService {
  constructor(private readonly repo: DiscoveryRepository) {}

  listCities(): Promise<City[]> {
    return this.repo.listCities();
  }

  async listVenues(query: VenueListQuery): Promise<Page<VenueSummary>> {
    const offset = decodeCursor(query.cursor);
    return page(await this.repo.listVenues(query, offset), query.limit, offset);
  }

  async getVenue(idOrSlug: string): Promise<VenueDetail> {
    const row = await this.repo.findVenue(idOrSlug, isUuid(idOrSlug));
    if (!row) throw new DomainError('NOT_FOUND', { detail: 'Theatre not found.' });
    const [summary] = await this.repo.hydrateVenues([row]);
    return {
      ...summary!,
      description: row.description,
      currency: row.currency,
      seatCategories: row.categories,
    };
  }

  /** Show times at one theatre on one date, grouped by movie. */
  async getVenueShows(idOrSlug: string, query: ShowsByDateQuery): Promise<VenueShowsResponse> {
    const venue = await this.repo.findVenue(idOrSlug, isUuid(idOrSlug));
    if (!venue) throw new DomainError('NOT_FOUND', { detail: 'Theatre not found.' });
    const date = query.date ?? todayIn(venue.timezone);
    const rows = await this.repo.listShows({ venueId: venue.id, date });

    const byEvent = new Map<string, Showtime[]>();
    for (const row of rows) {
      const list = byEvent.get(row.event_id) ?? [];
      list.push(toShowtime(row));
      byEvent.set(row.event_id, list);
    }
    const events = await this.repo.findEventsByIds([...byEvent.keys()]);
    events.sort((a, b) => a.title.localeCompare(b.title));
    return { date, events: events.map((event) => ({ event, shows: byEvent.get(event.id) ?? [] })) };
  }

  async listEvents(query: EventListQuery): Promise<Page<EventSummary>> {
    const offset = decodeCursor(query.cursor);
    return page(await this.repo.listEvents(query, offset), query.limit, offset);
  }

  async getEvent(idOrSlug: string): Promise<EventDetail> {
    const event = await this.repo.findEvent(idOrSlug, isUuid(idOrSlug));
    if (!event) throw new DomainError('NOT_FOUND', { detail: 'Movie not found.' });
    return event;
  }

  /**
   * Show times for one movie on one date, grouped by theatre. Without an explicit date,
   * "today" is taken in the city's time zone (or UTC when no city is given).
   */
  async getEventShows(idOrSlug: string, query: ShowsByDateQuery): Promise<EventShowsResponse> {
    const event = await this.repo.findEvent(idOrSlug, isUuid(idOrSlug));
    if (!event) throw new DomainError('NOT_FOUND', { detail: 'Movie not found.' });
    let date = query.date;
    if (!date) {
      const tz = query.cityId ? await this.repo.cityTimezone(query.cityId) : undefined;
      date = todayIn(tz ?? 'UTC');
    }
    const rows = await this.repo.listShows({
      eventId: event.id,
      date,
      ...(query.cityId && { cityId: query.cityId }),
    });

    const venues = new Map<string, EventShowsResponse['venues'][number]>();
    for (const row of rows) {
      let entry = venues.get(row.venue_id);
      if (!entry) {
        entry = {
          venue: {
            id: row.venue_id,
            slug: row.venue_slug,
            name: row.venue_name,
            timezone: row.venue_timezone,
            address: {
              line1: row.venue_address_line1,
              line2: row.venue_address_line2,
              postalCode: row.venue_postal_code,
            },
            amenities: parsePgArray(row.venue_amenities) as Amenity[],
            city: { id: row.city_id, name: row.city_name },
          },
          shows: [],
        };
        venues.set(row.venue_id, entry);
      }
      entry.shows.push(toShowtime(row));
    }
    return { date, venues: [...venues.values()] };
  }

  async getShow(showId: string): Promise<ShowDetail> {
    const found = isUuid(showId) ? await this.repo.findShow(showId) : undefined;
    if (!found) throw new DomainError('NOT_FOUND', { detail: 'Show not found.' });
    const { row, prices } = found;
    const [event] = await this.repo.findEventsByIds([row.event_id]);
    return {
      id: row.id,
      status: row.status,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      format: row.format,
      salesOpen: row.sales_open,
      event: event!,
      venue: {
        id: row.venue_id,
        slug: row.venue_slug,
        name: row.venue_name,
        timezone: row.timezone,
        currency: row.currency,
        city: { id: row.city_id, name: row.city_name },
      },
      hall: { id: row.hall_id, name: row.hall_name },
      layoutId: row.layout_id,
      prices: prices.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        colorHex: p.color_hex,
        price: { amountMinor: Number(p.price_minor), currency: p.currency },
      })),
    };
  }

  /** Header quick search: the top five theatres and movies. */
  async search(query: SearchQuery): Promise<SearchResponse> {
    const [venues, events] = await Promise.all([
      this.repo.listVenues({ q: query.q, cityId: query.cityId, limit: 5 }, 0),
      this.repo.listEvents({ q: query.q, cityId: query.cityId, limit: 5 }, 0),
    ]);
    return { venues: venues.slice(0, 5), events: events.slice(0, 5) };
  }
}
