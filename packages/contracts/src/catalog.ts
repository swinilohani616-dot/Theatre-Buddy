import { z } from 'zod';
import { moneySchema } from './money.js';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './pagination.js';

// ---------------------------------------------------------------------------
// Enumerations (mirrored by PostgreSQL enums in apps/api/database/schema/catalog.ts)
// ---------------------------------------------------------------------------

export const VENUE_TYPES = ['CINEMA', 'THEATRE', 'AUDITORIUM', 'CONCERT_HALL', 'OTHER'] as const;
export const VENUE_STATUSES = ['DRAFT', 'ACTIVE', 'INACTIVE'] as const;
export const HALL_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export const SHOW_FORMATS = ['2D', '3D', 'IMAX', '4DX'] as const;
export const EVENT_TYPES = ['MOVIE', 'PLAY', 'CONCERT', 'OTHER'] as const;
export const EVENT_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;
export const SHOW_STATUSES = [
  'SCHEDULED',
  'ON_SALE',
  'SALES_CLOSED',
  'CANCELLED',
  'COMPLETED',
] as const;

/** Amenities a theatre can advertise, filterable in discovery. */
export const AMENITIES = [
  'RECLINERS',
  'DOLBY_ATMOS',
  'IMAX',
  'WHEELCHAIR_ACCESS',
  'HEARING_LOOP',
  'PARKING',
  'FOOD_COURT',
] as const;

export const AMENITY_LABELS: Record<Amenity, string> = {
  RECLINERS: 'Recliners',
  DOLBY_ATMOS: 'Dolby Atmos',
  IMAX: 'IMAX',
  WHEELCHAIR_ACCESS: 'Wheelchair access',
  HEARING_LOOP: 'Hearing loop',
  PARKING: 'Parking',
  FOOD_COURT: 'Food court',
};

export type VenueType = (typeof VENUE_TYPES)[number];
export type ShowFormat = (typeof SHOW_FORMATS)[number];
export type EventType = (typeof EVENT_TYPES)[number];
export type ShowStatus = (typeof SHOW_STATUSES)[number];
export type Amenity = (typeof AMENITIES)[number];

// ---------------------------------------------------------------------------
// Shared field schemas
// ---------------------------------------------------------------------------

/** A calendar date with no time zone, e.g. `2026-12-20`, interpreted in the venue's time zone. */
export const localDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, 'Not a real calendar date');

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const timeZoneSchema = z.string().refine(isValidTimeZone, 'Unknown IANA time zone');

export const slugSchema = z
  .string()
  .min(2)
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens');

/** Converts a display name into a URL slug: "Galaxy Central, Pune" → "galaxy-central-pune". */
export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160);
}

const commaList = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).max(20));

const listQueryBase = {
  q: z.string().trim().min(1).max(100).optional(),
  cityId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).max(200).optional(),
};

// ---------------------------------------------------------------------------
// Public read models
// ---------------------------------------------------------------------------

export const citySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  region: z.string(),
  countryCode: z.string(),
  timezone: z.string(),
});
export type City = z.infer<typeof citySchema>;

export const hallSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  formats: z.array(z.enum(SHOW_FORMATS)),
});
export type HallSummary = z.infer<typeof hallSummarySchema>;

export const venueSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  venueType: z.enum(VENUE_TYPES),
  city: z.object({ id: z.string(), name: z.string() }),
  address: z.object({
    line1: z.string(),
    line2: z.string().nullable(),
    postalCode: z.string(),
  }),
  location: z.object({ lat: z.number(), lng: z.number() }).nullable(),
  timezone: z.string(),
  amenities: z.array(z.enum(AMENITIES)),
  imageUrl: z.string().nullable(),
  halls: z.array(hallSummarySchema),
  /** Cheapest seat across upcoming on-sale shows, or null when nothing is on sale. */
  priceFrom: moneySchema.nullable(),
});
export type VenueSummary = z.infer<typeof venueSummarySchema>;

export const seatCategorySchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  colorHex: z.string(),
});
export type SeatCategory = z.infer<typeof seatCategorySchema>;

export const venueDetailSchema = venueSummarySchema.extend({
  description: z.string().nullable(),
  currency: z.string(),
  seatCategories: z.array(seatCategorySchema),
});
export type VenueDetail = z.infer<typeof venueDetailSchema>;

export const eventSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  eventType: z.enum(EVENT_TYPES),
  title: z.string(),
  durationMinutes: z.number().int(),
  language: z.string(),
  certification: z.string().nullable(),
  genres: z.array(z.string()),
  posterUrl: z.string().nullable(),
  releaseDate: z.string().nullable(),
});
export type EventSummary = z.infer<typeof eventSummarySchema>;

export const eventDetailSchema = eventSummarySchema.extend({
  synopsis: z.string(),
  formats: z.array(z.enum(SHOW_FORMATS)),
});
export type EventDetail = z.infer<typeof eventDetailSchema>;

export const showtimeSchema = z.object({
  id: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  format: z.enum(SHOW_FORMATS),
  status: z.enum(SHOW_STATUSES),
  hall: z.object({ id: z.string(), name: z.string() }),
  priceFrom: moneySchema.nullable(),
  /**
   * Seat availability for show-time chips (available / filling fast / nearly sold out).
   * `seatsTotal` counts sellable seats (blocked seats excluded); `seatsAvailable` counts
   * seats nobody holds or has booked. Both are 0 before the show's inventory exists.
   */
  seatsAvailable: z.number().int().min(0),
  seatsTotal: z.number().int().min(0),
});
export type Showtime = z.infer<typeof showtimeSchema>;

/** GET /events/{id}/shows: show times for one movie on one date, grouped by theatre. */
export const eventShowsResponseSchema = z.object({
  date: z.string(),
  venues: z.array(
    z.object({
      venue: venueSummarySchema
        .pick({ id: true, slug: true, name: true, timezone: true, address: true, amenities: true })
        .extend({ city: z.object({ id: z.string(), name: z.string() }) }),
      shows: z.array(showtimeSchema),
    }),
  ),
});
export type EventShowsResponse = z.infer<typeof eventShowsResponseSchema>;

/** GET /venues/{id}/shows: show times at one theatre on one date, grouped by movie. */
export const venueShowsResponseSchema = z.object({
  date: z.string(),
  events: z.array(z.object({ event: eventSummarySchema, shows: z.array(showtimeSchema) })),
});
export type VenueShowsResponse = z.infer<typeof venueShowsResponseSchema>;

export const showDetailSchema = z.object({
  id: z.string(),
  status: z.enum(SHOW_STATUSES),
  startsAt: z.string(),
  endsAt: z.string(),
  format: z.enum(SHOW_FORMATS),
  salesOpen: z.boolean(),
  event: eventSummarySchema,
  venue: z.object({
    id: z.string(),
    slug: z.string(),
    name: z.string(),
    timezone: z.string(),
    currency: z.string(),
    city: z.object({ id: z.string(), name: z.string() }),
  }),
  hall: z.object({ id: z.string(), name: z.string() }),
  /** Seat layout used by this show; null until the hall has a published layout. */
  layoutId: z.string().nullable(),
  prices: z.array(seatCategorySchema.extend({ price: moneySchema })),
});
export type ShowDetail = z.infer<typeof showDetailSchema>;

export const searchResponseSchema = z.object({
  venues: z.array(venueSummarySchema),
  events: z.array(eventSummarySchema),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

// ---------------------------------------------------------------------------
// Query parameters
// ---------------------------------------------------------------------------

export const venueListQuerySchema = z.object({
  ...listQueryBase,
  amenities: commaList(z.enum(AMENITIES)).optional(),
  /** Only theatres showing this event (on `date`, if given). */
  eventId: z.uuid().optional(),
  date: localDateSchema.optional(),
});
export type VenueListQuery = z.infer<typeof venueListQuerySchema>;

export const eventListQuerySchema = z.object({
  ...listQueryBase,
  /** Only events with on-sale shows on this date (in each theatre's time zone). */
  date: localDateSchema.optional(),
  language: z.string().trim().min(1).max(40).optional(),
  genre: z.string().trim().min(1).max(40).optional(),
  format: z.enum(SHOW_FORMATS).optional(),
  type: z.enum(EVENT_TYPES).optional(),
});
export type EventListQuery = z.infer<typeof eventListQuerySchema>;

export const showsByDateQuerySchema = z.object({
  /** Defaults to today in the theatre's time zone. */
  date: localDateSchema.optional(),
  cityId: z.uuid().optional(),
});
export type ShowsByDateQuery = z.infer<typeof showsByDateQuerySchema>;

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
  cityId: z.uuid().optional(),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;
