import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  char,
  check,
  date,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { timestamps, tsvector, uuidv7Pk } from './columns.js';
import { hallLayouts } from './layouts.js';

// Enumerations mirror packages/contracts/src/catalog.ts.
export const venueType = pgEnum('venue_type', [
  'CINEMA',
  'THEATRE',
  'AUDITORIUM',
  'CONCERT_HALL',
  'OTHER',
]);
export const venueStatus = pgEnum('venue_status', ['DRAFT', 'ACTIVE', 'INACTIVE']);
export const venueAmenity = pgEnum('venue_amenity', [
  'RECLINERS',
  'DOLBY_ATMOS',
  'IMAX',
  'WHEELCHAIR_ACCESS',
  'HEARING_LOOP',
  'PARKING',
  'FOOD_COURT',
]);
export const hallStatus = pgEnum('hall_status', ['ACTIVE', 'INACTIVE']);
export const showFormat = pgEnum('show_format', ['2D', '3D', 'IMAX', '4DX']);
export const eventType = pgEnum('event_type', ['MOVIE', 'PLAY', 'CONCERT', 'OTHER']);
export const eventStatus = pgEnum('event_status', ['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const showStatus = pgEnum('show_status', [
  'SCHEDULED',
  'ON_SALE',
  'SALES_CLOSED',
  'CANCELLED',
  'COMPLETED',
]);

export const cities = pgTable(
  'cities',
  {
    id: uuidv7Pk(),
    slug: varchar({ length: 120 }).notNull().unique(),
    name: varchar({ length: 100 }).notNull(),
    region: varchar({ length: 100 }).notNull(),
    countryCode: char({ length: 2 }).notNull(),
    timezone: text().notNull(),
    ...timestamps,
  },
  (t) => [unique('cities_country_region_name_unique').on(t.countryCode, t.region, t.name)],
);

/** A theatre in the UI (docs/01 §2a). */
export const venues = pgTable(
  'venues',
  {
    id: uuidv7Pk(),
    cityId: uuid()
      .notNull()
      .references(() => cities.id),
    name: varchar({ length: 150 }).notNull(),
    slug: varchar({ length: 160 }).notNull().unique(),
    venueType: venueType().notNull().default('CINEMA'),
    addressLine1: varchar({ length: 200 }).notNull(),
    addressLine2: varchar({ length: 200 }),
    postalCode: varchar({ length: 20 }).notNull(),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    timezone: text().notNull(),
    currency: char({ length: 3 }).notNull(),
    taxRateBps: integer().notNull().default(0),
    convenienceFeeMinor: bigint({ mode: 'number' }).notNull().default(0),
    holdTtlSeconds: integer().notNull().default(480),
    amenities: venueAmenity()
      .array()
      .notNull()
      .default(sql`'{}'`),
    imageUrl: varchar({ length: 500 }),
    description: text(),
    status: venueStatus().notNull().default('DRAFT'),
    searchVector: tsvector().generatedAlwaysAs(
      sql`setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
          setweight(to_tsvector('simple', coalesce(address_line1, '') || ' ' || coalesce(address_line2, '') || ' ' || coalesce(postal_code, '')), 'C')`,
    ),
    ...timestamps,
  },
  (t) => [
    index('venues_city_status_idx').on(t.cityId, t.status),
    index('venues_search_idx').using('gin', t.searchVector),
    index('venues_name_trgm_idx').using('gin', t.name.op('gin_trgm_ops')),
    index('venues_amenities_idx').using('gin', t.amenities),
    check('venues_tax_rate_range', sql`${t.taxRateBps} BETWEEN 0 AND 10000`),
    check('venues_fee_non_negative', sql`${t.convenienceFeeMinor} >= 0`),
    check('venues_hold_ttl_range', sql`${t.holdTtlSeconds} BETWEEN 120 AND 1800`),
    check('venues_latitude_range', sql`${t.latitude} BETWEEN -90 AND 90`),
    check('venues_longitude_range', sql`${t.longitude} BETWEEN -180 AND 180`),
    check('venues_currency_format', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

export const halls = pgTable(
  'halls',
  {
    id: uuidv7Pk(),
    venueId: uuid()
      .notNull()
      .references(() => venues.id),
    name: varchar({ length: 80 }).notNull(),
    formats: showFormat()
      .array()
      .notNull()
      .default(sql`'{2D}'`),
    status: hallStatus().notNull().default('ACTIVE'),
    /** Layout used for newly scheduled shows (docs/03 §4). */
    activeLayoutId: uuid().references((): AnyPgColumn => hallLayouts.id),
    ...timestamps,
  },
  (t) => [
    unique('halls_venue_name_unique').on(t.venueId, t.name),
    check('halls_formats_not_empty', sql`cardinality(${t.formats}) > 0`),
  ],
);

export const seatCategories = pgTable(
  'seat_categories',
  {
    id: uuidv7Pk(),
    venueId: uuid()
      .notNull()
      .references(() => venues.id),
    code: varchar({ length: 30 }).notNull(),
    name: varchar({ length: 60 }).notNull(),
    colorHex: char({ length: 7 }).notNull(),
    sortOrder: smallint().notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique('seat_categories_venue_code_unique').on(t.venueId, t.code),
    check('seat_categories_color_hex', sql`${t.colorHex} ~ '^#[0-9a-fA-F]{6}$'`),
  ],
);

/** A movie, play or concert (docs/03 §5). */
export const events = pgTable(
  'events',
  {
    id: uuidv7Pk(),
    eventType: eventType().notNull().default('MOVIE'),
    title: varchar({ length: 200 }).notNull(),
    slug: varchar({ length: 160 }).notNull().unique(),
    synopsis: text().notNull(),
    durationMinutes: smallint().notNull(),
    language: varchar({ length: 40 }).notNull(),
    certification: varchar({ length: 10 }),
    genres: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    posterUrl: varchar({ length: 500 }),
    releaseDate: date({ mode: 'string' }),
    status: eventStatus().notNull().default('DRAFT'),
    searchVector: tsvector().generatedAlwaysAs(
      sql`setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
          setweight(to_tsvector('simple', coalesce(synopsis, '')), 'D')`,
    ),
    ...timestamps,
  },
  (t) => [
    index('events_status_idx').on(t.status),
    index('events_genres_idx').using('gin', t.genres),
    index('events_search_idx').using('gin', t.searchVector),
    index('events_title_trgm_idx').using('gin', t.title.op('gin_trgm_ops')),
    check('events_duration_range', sql`${t.durationMinutes} BETWEEN 1 AND 600`),
  ],
);

/**
 * An event in a hall at a time. The "no overlapping shows in one hall" rule is an
 * exclusion constraint added in a hand-written migration (Drizzle cannot express it).
 */
export const shows = pgTable(
  'shows',
  {
    id: uuidv7Pk(),
    eventId: uuid()
      .notNull()
      .references(() => events.id),
    hallId: uuid()
      .notNull()
      .references(() => halls.id),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    format: showFormat().notNull(),
    /** Frozen seat layout the show sells; set at scheduling or, at the latest, when sales open. */
    layoutId: uuid().references((): AnyPgColumn => hallLayouts.id),
    status: showStatus().notNull().default('SCHEDULED'),
    /** Bumped on every seat state change; drives realtime gap detection (docs/02 §5). */
    availabilityVersion: bigint({ mode: 'number' }).notNull().default(0),
    /** Overrides the venue's hold TTL when set. */
    holdTtlSeconds: integer(),
    ...timestamps,
  },
  (t) => [
    index('shows_hall_start_idx').on(t.hallId, t.startsAt),
    index('shows_event_start_on_sale_idx')
      .on(t.eventId, t.startsAt)
      .where(sql`${t.status} = 'ON_SALE'`),
    check('shows_ends_after_start', sql`${t.endsAt} > ${t.startsAt}`),
    check('shows_hold_ttl_range', sql`${t.holdTtlSeconds} BETWEEN 120 AND 1800`),
  ],
);

export const showCategoryPrices = pgTable(
  'show_category_prices',
  {
    showId: uuid()
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    categoryId: uuid()
      .notNull()
      .references(() => seatCategories.id),
    priceMinor: bigint({ mode: 'number' }).notNull(),
    currency: char({ length: 3 }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.showId, t.categoryId] }),
    check('show_category_prices_non_negative', sql`${t.priceMinor} >= 0`),
  ],
);
