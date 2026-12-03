import { z } from 'zod';
import { STAFF_ROLES } from './admin-catalog.js';
import {
  AMENITIES,
  HALL_STATUSES,
  SHOW_FORMATS,
  SHOW_STATUSES,
  VENUE_STATUSES,
  VENUE_TYPES,
} from './catalog.js';
import { LAYOUT_STATUSES, layoutSpecSchema } from './layout.js';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, pageSchema } from './pagination.js';

/**
 * Admin read models for Phase 8A (venues): the overview, theatres, halls and layout versions.
 * Writes reuse the Phase 2/3 admin APIs (admin-catalog.ts, layout.ts).
 *
 * Scope: platform admins see every theatre; staff see only the theatres they hold a
 * `venue_staff_roles` row for (any role). Changing a theatre still needs VENUE_MANAGER.
 */

// ---------------------------------------------------------------------------
// Theatres
// ---------------------------------------------------------------------------

export const adminVenueListQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  status: z.enum(VENUE_STATUSES).optional(),
  cityId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().min(1).max(300).optional(),
});
export type AdminVenueListQuery = z.infer<typeof adminVenueListQuerySchema>;

export const adminVenueSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  venueType: z.enum(VENUE_TYPES),
  status: z.enum(VENUE_STATUSES),
  city: z.object({ id: z.string(), name: z.string() }),
  addressLine1: z.string(),
  hallCount: z.number().int(),
  /** Halls with a published layout (ready for shows). */
  hallsWithLayout: z.number().int(),
  updatedAt: z.string(),
});
export type AdminVenueSummary = z.infer<typeof adminVenueSummarySchema>;

export const adminVenuePageSchema = pageSchema(adminVenueSummarySchema);
export type AdminVenuePage = z.infer<typeof adminVenuePageSchema>;

export const adminSeatCategorySchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  colorHex: z.string(),
  sortOrder: z.number().int(),
});
export type AdminSeatCategory = z.infer<typeof adminSeatCategorySchema>;

export const adminHallSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  formats: z.array(z.enum(SHOW_FORMATS)),
  status: z.enum(HALL_STATUSES),
  activeLayout: z
    .object({ id: z.string(), version: z.number().int(), seatCount: z.number().int() })
    .nullable(),
  /** Unpublished draft versions waiting for review. */
  draftCount: z.number().int(),
});
export type AdminHallSummary = z.infer<typeof adminHallSummarySchema>;

export const adminVenueDetailSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  venueType: z.enum(VENUE_TYPES),
  status: z.enum(VENUE_STATUSES),
  city: z.object({ id: z.string(), name: z.string() }),
  addressLine1: z.string(),
  addressLine2: z.string().nullable(),
  postalCode: z.string(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  timezone: z.string(),
  currency: z.string(),
  taxRateBps: z.number().int(),
  convenienceFeeMinor: z.number().int(),
  holdTtlSeconds: z.number().int(),
  amenities: z.array(z.enum(AMENITIES)),
  imageUrl: z.string().nullable(),
  description: z.string().nullable(),
  updatedAt: z.string(),
  halls: z.array(adminHallSummarySchema),
  seatCategories: z.array(adminSeatCategorySchema),
  /** What the caller may do here: managers (and platform admins) may change the theatre. */
  access: z.object({
    canManage: z.boolean(),
    roles: z.array(z.enum(STAFF_ROLES)),
  }),
});
export type AdminVenueDetail = z.infer<typeof adminVenueDetailSchema>;

export const adminCitySchema = z.object({
  id: z.string(),
  name: z.string(),
  region: z.string(),
  countryCode: z.string(),
  timezone: z.string(),
});
export type AdminCity = z.infer<typeof adminCitySchema>;

// ---------------------------------------------------------------------------
// Halls and layout versions
// ---------------------------------------------------------------------------

export const adminHallDetailSchema = adminHallSummarySchema.extend({
  venue: z.object({ id: z.string(), name: z.string(), currency: z.string() }),
  seatCategories: z.array(adminSeatCategorySchema),
  canManage: z.boolean(),
});
export type AdminHallDetail = z.infer<typeof adminHallDetailSchema>;

export const layoutVersionSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  status: z.enum(LAYOUT_STATUSES),
  seatCount: z.number().int(),
  createdAt: z.string(),
  publishedAt: z.string().nullable(),
  createdBy: z.string().nullable(),
  /** The hall's active layout: the one new shows use. */
  active: z.boolean(),
});
export type LayoutVersion = z.infer<typeof layoutVersionSchema>;

export const layoutVersionListSchema = z.object({ items: z.array(layoutVersionSchema) });

/** A stored version's spec, used as the starting point for the next version. */
export const layoutVersionSpecSchema = z.object({
  id: z.string(),
  hallId: z.string(),
  version: z.number().int(),
  status: z.enum(LAYOUT_STATUSES),
  spec: layoutSpecSchema,
});
export type LayoutVersionSpec = z.infer<typeof layoutVersionSpecSchema>;

/** Issue codes reported by layout validation (geometry plus the theatre's categories). */
export const LAYOUT_ISSUE_CODES = [
  'OUT_OF_BOUNDS',
  'TOO_CLOSE_TO_SCREEN',
  'OVERLAP',
  'ABOVE_CEILING',
  'UNKNOWN_UNSELLABLE_SEAT',
  'DUPLICATE_LABEL',
  'NO_SELLABLE_SEATS',
  'UNKNOWN_CATEGORY',
] as const;
export type LayoutIssueCodeDto = (typeof LAYOUT_ISSUE_CODES)[number];

export const layoutIssueSchema = z.object({
  code: z.enum(LAYOUT_ISSUE_CODES),
  message: z.string(),
  seats: z.array(z.string()),
});
export type LayoutIssueDto = z.infer<typeof layoutIssueSchema>;

/** Dry-run report: what publishing this spec would produce, without saving anything. */
export const layoutValidationReportSchema = z.object({
  valid: z.boolean(),
  seatCount: z.number().int(),
  sellableSeatCount: z.number().int(),
  wheelchairSpaces: z.number().int(),
  issues: z.array(layoutIssueSchema),
});
export type LayoutValidationReport = z.infer<typeof layoutValidationReportSchema>;

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export const overviewShowSchema = z.object({
  id: z.string(),
  startsAt: z.string(),
  status: z.enum(SHOW_STATUSES),
  format: z.enum(SHOW_FORMATS),
  eventTitle: z.string(),
  /** The time zone shows the theatre's local time, as printed on tickets. */
  venue: z.object({ id: z.string(), name: z.string(), timezone: z.string() }),
  hall: z.object({ id: z.string(), name: z.string() }),
  /** Sellable seats in the show's inventory; 0 until sales open. */
  capacity: z.number().int(),
  booked: z.number().int(),
  held: z.number().int(),
  /** booked / capacity, or null when the show has no inventory yet. */
  occupancy: z.number().min(0).max(1).nullable(),
});
export type OverviewShow = z.infer<typeof overviewShowSchema>;

export const salesFigureSchema = z.object({
  grossMinor: z.number().int(),
  bookings: z.number().int(),
  tickets: z.number().int(),
});
export type SalesFigure = z.infer<typeof salesFigureSchema>;

export const salesByCurrencySchema = z.object({
  currency: z.string(),
  today: salesFigureSchema,
  last7Days: salesFigureSchema,
  /** One entry per local day, oldest first, today last (7 entries). */
  days: z.array(salesFigureSchema.extend({ date: z.string() })),
});
export type SalesByCurrency = z.infer<typeof salesByCurrencySchema>;

export const adminOverviewSchema = z.object({
  generatedAt: z.string(),
  scope: z.object({
    allTheatres: z.boolean(),
    venueCount: z.number().int(),
  }),
  today: z.object({
    shows: z.number().int(),
    onSale: z.number().int(),
    cancelled: z.number().int(),
    seatsSold: z.number().int(),
    capacity: z.number().int(),
    occupancy: z.number().min(0).max(1).nullable(),
  }),
  shows: z.array(overviewShowSchema),
  sales: z.array(salesByCurrencySchema),
});
export type AdminOverview = z.infer<typeof adminOverviewSchema>;
