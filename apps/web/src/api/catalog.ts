import {
  citySchema,
  eventDetailSchema,
  eventShowsResponseSchema,
  eventSummarySchema,
  pageSchema,
  searchResponseSchema,
  showDetailSchema,
  venueDetailSchema,
  venueShowsResponseSchema,
  venueSummarySchema,
  type Amenity,
  type ShowFormat,
} from '@theatre-buddy/contracts';
import { z } from 'zod';
import { apiRequest } from './client';

/** Builds a query string, skipping empty values. */
function qs(params: Record<string, string | number | undefined | null | string[]>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) search.set(key, value.join(','));
    } else {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export interface VenueFilters {
  q?: string | undefined;
  cityId?: string | undefined;
  amenities?: Amenity[] | undefined;
}

export interface EventFilters {
  q?: string | undefined;
  cityId?: string | undefined;
  date?: string | undefined;
  language?: string | undefined;
  format?: ShowFormat | undefined;
}

/** TanStack Query keys: one place, so invalidation stays consistent. */
export const catalogKeys = {
  cities: ['cities'] as const,
  venues: (filters: VenueFilters) => ['venues', filters] as const,
  venue: (slug: string) => ['venue', slug] as const,
  venueShows: (slug: string, date: string) => ['venue', slug, 'shows', date] as const,
  events: (filters: EventFilters) => ['events', filters] as const,
  event: (slug: string) => ['event', slug] as const,
  eventShows: (slug: string, date: string, cityId: string | undefined) =>
    ['event', slug, 'shows', date, cityId] as const,
  show: (id: string) => ['show', id] as const,
  search: (q: string, cityId: string | undefined) => ['search', q, cityId] as const,
};

type Signal = { signal?: AbortSignal };

export const fetchCities = ({ signal }: Signal = {}) =>
  apiRequest('/api/v1/cities', z.array(citySchema), signal ? { signal } : {});

export const fetchVenues = (filters: VenueFilters, { signal }: Signal = {}) =>
  apiRequest(
    `/api/v1/venues${qs({ ...filters, limit: 50 })}`,
    pageSchema(venueSummarySchema),
    signal ? { signal } : {},
  );

export const fetchVenue = (slug: string, { signal }: Signal = {}) =>
  apiRequest(
    `/api/v1/venues/${encodeURIComponent(slug)}`,
    venueDetailSchema,
    signal ? { signal } : {},
  );

export const fetchVenueShows = (slug: string, date: string, { signal }: Signal = {}) =>
  apiRequest(
    `/api/v1/venues/${encodeURIComponent(slug)}/shows${qs({ date })}`,
    venueShowsResponseSchema,
    signal ? { signal } : {},
  );

export const fetchEvents = (filters: EventFilters, { signal }: Signal = {}) =>
  apiRequest(
    `/api/v1/events${qs({ ...filters, limit: 50 })}`,
    pageSchema(eventSummarySchema),
    signal ? { signal } : {},
  );

export const fetchEvent = (slug: string, { signal }: Signal = {}) =>
  apiRequest(
    `/api/v1/events/${encodeURIComponent(slug)}`,
    eventDetailSchema,
    signal ? { signal } : {},
  );

export const fetchEventShows = (
  slug: string,
  date: string,
  cityId: string | undefined,
  { signal }: Signal = {},
) =>
  apiRequest(
    `/api/v1/events/${encodeURIComponent(slug)}/shows${qs({ date, cityId })}`,
    eventShowsResponseSchema,
    signal ? { signal } : {},
  );

export const fetchShow = (id: string, { signal }: Signal = {}) =>
  apiRequest(`/api/v1/shows/${encodeURIComponent(id)}`, showDetailSchema, signal ? { signal } : {});

export const fetchSearch = (q: string, cityId: string | undefined, { signal }: Signal = {}) =>
  apiRequest(`/api/v1/search${qs({ q, cityId })}`, searchResponseSchema, signal ? { signal } : {});
