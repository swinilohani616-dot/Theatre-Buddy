import { z } from 'zod';
import {
  AMENITIES,
  EVENT_STATUSES,
  EVENT_TYPES,
  HALL_STATUSES,
  SHOW_FORMATS,
  VENUE_STATUSES,
  VENUE_TYPES,
  localDateSchema,
  slugSchema,
  timeZoneSchema,
} from './catalog.js';
import { currencySchema } from './money.js';

export const STAFF_ROLES = ['VENUE_MANAGER', 'BOX_OFFICE', 'SCANNER'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

const name = (max: number) => z.string().trim().min(1).max(max);

// Cities ----------------------------------------------------------------------

export const createCitySchema = z.object({
  name: name(100),
  region: name(100),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/, 'Use a 2-letter ISO country code')
    .length(2),
  timezone: timeZoneSchema,
  slug: slugSchema.optional(),
});
export type CreateCityRequest = z.infer<typeof createCitySchema>;
export const updateCitySchema = createCitySchema.partial();

// Venues (theatres) ------------------------------------------------------------

export const createVenueSchema = z.object({
  cityId: z.uuid(),
  name: name(150),
  slug: slugSchema.optional(),
  venueType: z.enum(VENUE_TYPES).default('CINEMA'),
  addressLine1: name(200),
  addressLine2: z.string().trim().max(200).optional(),
  postalCode: name(20),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  /** Defaults to the city's time zone. */
  timezone: timeZoneSchema.optional(),
  currency: currencySchema,
  taxRateBps: z.number().int().min(0).max(10_000).default(0),
  convenienceFeeMinor: z.number().int().min(0).default(0),
  holdTtlSeconds: z.number().int().min(120).max(1800).default(480),
  amenities: z.array(z.enum(AMENITIES)).max(AMENITIES.length).default([]),
  imageUrl: z.string().trim().max(500).optional(),
  description: z.string().trim().max(2000).optional(),
  status: z.enum(VENUE_STATUSES).default('DRAFT'),
});
export type CreateVenueRequest = z.infer<typeof createVenueSchema>;

export const updateVenueSchema = createVenueSchema
  .omit({ cityId: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateVenueRequest = z.infer<typeof updateVenueSchema>;

export const grantStaffRoleSchema = z.object({
  email: z.email(),
  role: z.enum(STAFF_ROLES),
});
export type GrantStaffRoleRequest = z.infer<typeof grantStaffRoleSchema>;

// Halls and seat categories ---------------------------------------------------------

export const createHallSchema = z.object({
  name: name(80),
  formats: z.array(z.enum(SHOW_FORMATS)).min(1).max(SHOW_FORMATS.length),
});
export const updateHallSchema = createHallSchema
  .extend({ status: z.enum(HALL_STATUSES) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const createSeatCategorySchema = z.object({
  code: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{1,29}$/, 'Use UPPER_CASE letters, digits and underscores'),
  name: name(60),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour such as #B4485F'),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export const updateSeatCategorySchema = createSeatCategorySchema
  .omit({ code: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

// Events (movies) ---------------------------------------------------------------

export const createEventSchema = z.object({
  eventType: z.enum(EVENT_TYPES).default('MOVIE'),
  title: name(200),
  slug: slugSchema.optional(),
  synopsis: z.string().trim().min(1).max(4000),
  durationMinutes: z.number().int().min(1).max(600),
  language: name(40),
  certification: z.string().trim().max(10).optional(),
  genres: z.array(name(40)).max(10).default([]),
  posterUrl: z.string().trim().max(500).optional(),
  releaseDate: localDateSchema.optional(),
  status: z.enum(EVENT_STATUSES).default('DRAFT'),
});
export type CreateEventRequest = z.infer<typeof createEventSchema>;
export const updateEventSchema = createEventSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

// Shows and prices ----------------------------------------------------------------

export const categoryPriceSchema = z.object({
  categoryId: z.uuid(),
  amountMinor: z.number().int().min(0).max(10_000_000),
});

export const setShowPricesSchema = z.object({
  prices: z
    .array(categoryPriceSchema)
    .min(1)
    .refine((list) => new Set(list.map((p) => p.categoryId)).size === list.length, {
      message: 'Each category may appear only once',
    }),
});
export type SetShowPricesRequest = z.infer<typeof setShowPricesSchema>;

export const createShowSchema = z.object({
  eventId: z.uuid(),
  hallId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  format: z.enum(SHOW_FORMATS),
  prices: setShowPricesSchema.shape.prices.optional(),
});
export type CreateShowRequest = z.infer<typeof createShowSchema>;

export const updateShowSchema = z
  .object({
    startsAt: z.iso.datetime({ offset: true }),
    format: z.enum(SHOW_FORMATS),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateShowRequest = z.infer<typeof updateShowSchema>;

/** Minimal shape returned by admin create/update endpoints. */
export const createdSchema = z.object({ id: z.string() });
