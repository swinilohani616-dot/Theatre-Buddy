import { z } from 'zod';
import { categoryPriceSchema } from './admin-catalog.js';
import { SHOW_FORMATS, SHOW_STATUSES, localDateSchema } from './catalog.js';
import {
  BOOKING_STATUSES,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  TICKET_SCAN_RESULTS,
  TICKET_STATUSES,
  bookingRefSchema,
} from './checkout.js';
import { moneySchema } from './money.js';
import { MAX_PAGE_SIZE, pageSchema } from './pagination.js';

/**
 * Admin operations (Phase 8B, docs/04 §11): shows (scheduling with recurrence, pricing,
 * sales, cancellation with mass refund), bookings (search, detail, refund), the live seat
 * monitor and seat blocking.
 */

const isoDateTime = z.iso.datetime({ offset: true });
const uuidList = (max: number) =>
  z
    .array(z.uuid())
    .min(1)
    .max(max)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'Each id may appear only once' });

// Options for the admin forms --------------------------------------------------------

export const adminOperationsOptionsSchema = z.object({
  /** Theatres the caller may see (all for platform admins, assigned ones for staff). */
  venues: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      timezone: z.string(),
      currency: z.string(),
      /** The caller may change shows and block seats here (VENUE_MANAGER or platform admin). */
      canManage: z.boolean(),
      halls: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          formats: z.array(z.enum(SHOW_FORMATS)),
          active: z.boolean(),
          hasLayout: z.boolean(),
        }),
      ),
      categories: z.array(
        z.object({ id: z.string(), code: z.string(), name: z.string(), colorHex: z.string() }),
      ),
    }),
  ),
  events: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      durationMinutes: z.number().int(),
      status: z.string(),
    }),
  ),
});
export type AdminOperationsOptions = z.infer<typeof adminOperationsOptionsSchema>;

// Shows list and detail --------------------------------------------------------------

export const adminShowsQuerySchema = z.object({
  venueId: z.uuid().optional(),
  hallId: z.uuid().optional(),
  eventId: z.uuid().optional(),
  /** Calendar date in the theatre's time zone. */
  date: localDateSchema.optional(),
  status: z.enum(SHOW_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
  cursor: z.string().min(1).max(200).optional(),
});
export type AdminShowsQuery = z.infer<typeof adminShowsQuerySchema>;
export type AdminShowsQueryInput = z.input<typeof adminShowsQuerySchema>;

export const seatCountsSchema = z.object({
  total: z.number().int(),
  available: z.number().int(),
  held: z.number().int(),
  booked: z.number().int(),
  blocked: z.number().int(),
});
export type SeatCounts = z.infer<typeof seatCountsSchema>;

export const CANCELLATION_STATUSES = ['IN_PROGRESS', 'DONE'] as const;

/** Progress of a show cancellation's mass refund, run by the worker in batches. */
export const showCancellationSchema = z.object({
  status: z.enum(CANCELLATION_STATUSES),
  reason: z.string(),
  notifyCustomers: z.boolean(),
  requestedAt: isoDateTime,
  completedAt: isoDateTime.nullable(),
  /** Confirmed bookings refunded by the cancellation so far. */
  bookingsProcessed: z.number().int(),
  /** Confirmed bookings still waiting for the worker. */
  bookingsRemaining: z.number().int(),
  holdsReleased: z.number().int(),
  refunds: z.object({
    succeeded: z.number().int(),
    pending: z.number().int(),
    failed: z.number().int(),
  }),
  lastError: z.string().nullable(),
});
export type ShowCancellation = z.infer<typeof showCancellationSchema>;

export const adminShowListItemSchema = z.object({
  id: z.string(),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  status: z.enum(SHOW_STATUSES),
  format: z.enum(SHOW_FORMATS),
  event: z.object({ id: z.string(), title: z.string() }),
  hall: z.object({ id: z.string(), name: z.string() }),
  venue: z.object({ id: z.string(), name: z.string(), timezone: z.string() }),
  currency: z.string(),
  prices: z.array(categoryPriceSchema),
  /** Null until the show has a seat inventory (sales opened or a seat blocked). */
  seats: seatCountsSchema.nullable(),
  confirmedBookings: z.number().int(),
  canManage: z.boolean(),
  cancellation: showCancellationSchema.nullable(),
});
export type AdminShowListItem = z.infer<typeof adminShowListItemSchema>;

export const adminShowPageSchema = pageSchema(adminShowListItemSchema);
export type AdminShowPage = z.infer<typeof adminShowPageSchema>;

export const adminShowDetailSchema = adminShowListItemSchema.extend({
  layoutId: z.string().nullable(),
  categories: z.array(
    z.object({ id: z.string(), code: z.string(), name: z.string(), colorHex: z.string() }),
  ),
});
export type AdminShowDetail = z.infer<typeof adminShowDetailSchema>;

// Scheduling with recurrence -----------------------------------------------------------

/** "HH:MM", 24-hour clock, in the theatre's time zone. */
export const localTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time such as 18:30');

/** Longest date range one schedule request may cover. */
export const MAX_SCHEDULE_DAYS = 62;
/** Most shows one schedule request may create. */
export const MAX_SCHEDULE_OCCURRENCES = 300;

export const scheduleShowsRequestSchema = z
  .object({
    eventId: z.uuid(),
    hallId: z.uuid(),
    format: z.enum(SHOW_FORMATS),
    /** First and last calendar day (inclusive) in the theatre's time zone. */
    startDate: localDateSchema,
    endDate: localDateSchema,
    /** Start times on each day, in the theatre's time zone. */
    times: z
      .array(localTimeSchema)
      .min(1)
      .max(12)
      .refine((t) => new Set(t).size === t.length, { message: 'Each time may appear only once' }),
    /** ISO weekdays (1 = Monday … 7 = Sunday); every day when omitted. */
    daysOfWeek: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .default([1, 2, 3, 4, 5, 6, 7]),
    prices: z
      .array(categoryPriceSchema)
      .refine((list) => new Set(list.map((p) => p.categoryId)).size === list.length, {
        message: 'Each category may appear only once',
      })
      .optional(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    path: ['endDate'],
    message: 'Must be on or after the first day',
  })
  .refine(
    (v) =>
      (Date.parse(`${v.endDate}T00:00:00Z`) - Date.parse(`${v.startDate}T00:00:00Z`)) / 86_400_000 <
      MAX_SCHEDULE_DAYS,
    { path: ['endDate'], message: `Schedule at most ${MAX_SCHEDULE_DAYS} days at once` },
  );
export type ScheduleShowsRequest = z.infer<typeof scheduleShowsRequestSchema>;
export type ScheduleShowsRequestInput = z.input<typeof scheduleShowsRequestSchema>;

export const SCHEDULE_SKIP_REASONS = ['HALL_OVERLAP', 'IN_THE_PAST', 'OVERLAPS_REQUEST'] as const;
export type ScheduleSkipReason = (typeof SCHEDULE_SKIP_REASONS)[number];

export const scheduleOccurrenceSchema = z.object({
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  localDate: z.string(),
  localTime: z.string(),
  /** Null when the show can be created. */
  skipReason: z.enum(SCHEDULE_SKIP_REASONS).nullable(),
  /** The existing show it clashes with (HALL_OVERLAP). */
  clashesWith: z
    .object({ showId: z.string(), eventTitle: z.string(), startsAt: isoDateTime })
    .nullable(),
});
export type ScheduleOccurrence = z.infer<typeof scheduleOccurrenceSchema>;

export const schedulePreviewResponseSchema = z.object({
  timezone: z.string(),
  occurrences: z.array(scheduleOccurrenceSchema),
  createCount: z.number().int(),
  skipCount: z.number().int(),
});
export type SchedulePreviewResponse = z.infer<typeof schedulePreviewResponseSchema>;

export const scheduleShowsResponseSchema = z.object({
  created: z.array(z.object({ showId: z.string(), startsAt: isoDateTime })),
  skipped: z.array(z.object({ startsAt: isoDateTime, reason: z.enum(SCHEDULE_SKIP_REASONS) })),
});
export type ScheduleShowsResponse = z.infer<typeof scheduleShowsResponseSchema>;

// Pricing grid, sales and cancellation -----------------------------------------------------

/**
 * Bulk price edit: the given categories get the given price on every selected show (other
 * categories keep theirs). All shows must belong to one theatre.
 */
export const bulkShowPricesRequestSchema = z.object({
  showIds: uuidList(100),
  prices: z
    .array(categoryPriceSchema)
    .min(1)
    .refine((list) => new Set(list.map((p) => p.categoryId)).size === list.length, {
      message: 'Each category may appear only once',
    }),
});
export type BulkShowPricesRequest = z.infer<typeof bulkShowPricesRequestSchema>;

export const bulkShowPricesResponseSchema = z.object({ updated: z.number().int() });

export const cancelShowRequestSchema = z.preprocess(
  (value) => value ?? {},
  z.object({
    reason: z.string().trim().min(3).max(300).default('Cancelled by the theatre'),
    /** Email every customer with a confirmed booking that the show is cancelled. */
    notifyCustomers: z.boolean().default(true),
  }),
);
export type CancelShowRequest = z.infer<typeof cancelShowRequestSchema>;
export type CancelShowRequestInput = z.input<typeof cancelShowRequestSchema>;

export const cancelShowResponseSchema = z.object({
  id: z.string(),
  status: z.enum(SHOW_STATUSES),
  cancellation: showCancellationSchema,
});
export type CancelShowResponse = z.infer<typeof cancelShowResponseSchema>;

export const showStatusResponseSchema = z.object({
  id: z.string(),
  status: z.enum(SHOW_STATUSES),
});

// Live seat monitor and seat blocking ---------------------------------------------------------

export const SEAT_BLOCK_REASONS = ['HOUSE_SEAT', 'BROKEN', 'OTHER'] as const;
export type SeatBlockReason = (typeof SEAT_BLOCK_REASONS)[number];

export const blockSeatsRequestSchema = z.object({
  seatIds: uuidList(200),
  reason: z.enum(SEAT_BLOCK_REASONS),
  note: z.string().trim().max(200).optional(),
});
export type BlockSeatsRequest = z.infer<typeof blockSeatsRequestSchema>;

export const unblockSeatsRequestSchema = z.object({ seatIds: uuidList(200) });
export type UnblockSeatsRequest = z.infer<typeof unblockSeatsRequestSchema>;

export const seatBlockResultSchema = z.object({
  /** Seats whose state changed (already blocked / already free seats are left alone). */
  changedSeatIds: z.array(z.string()),
  version: z.number().int(),
});
export type SeatBlockResult = z.infer<typeof seatBlockResultSchema>;

/** One seat that is not simply available, with who holds, booked or blocked it. */
export const occupiedSeatSchema = z.discriminatedUnion('state', [
  z.object({
    state: z.literal('H'),
    seatId: z.string(),
    label: z.string(),
    holdId: z.string(),
    heldUntil: isoDateTime,
    /** ACTIVE (choosing) or CHECKOUT (paying). */
    holdStatus: z.string(),
    customerEmail: z.string().nullable(),
    /** The booking being paid for, when the hold is in checkout. */
    bookingId: z.string().nullable(),
    bookingRef: z.string().nullable(),
  }),
  z.object({
    state: z.literal('B'),
    seatId: z.string(),
    label: z.string(),
    bookingId: z.string(),
    bookingRef: z.string(),
    customerEmail: z.string(),
  }),
  z.object({
    state: z.literal('X'),
    seatId: z.string(),
    label: z.string(),
    reason: z.enum(SEAT_BLOCK_REASONS),
    note: z.string().nullable(),
    blockedAt: isoDateTime,
    blockedBy: z.string().nullable(),
  }),
]);
export type OccupiedSeat = z.infer<typeof occupiedSeatSchema>;

export const showOccupancySchema = z.object({
  showId: z.string(),
  version: z.number().int(),
  counts: seatCountsSchema,
  byCategory: z.array(
    z.object({ categoryId: z.string(), name: z.string() }).extend(seatCountsSchema.shape),
  ),
  seats: z.array(occupiedSeatSchema),
});
export type ShowOccupancy = z.infer<typeof showOccupancySchema>;

// Bookings ---------------------------------------------------------------------------

export const adminBookingsQuerySchema = z.object({
  /** Booking reference (exact, case-insensitive). */
  ref: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(bookingRefSchema)
    .optional(),
  /** Customer or contact email (case-insensitive substring). */
  email: z.string().trim().min(3).max(254).optional(),
  showId: z.uuid().optional(),
  venueId: z.uuid().optional(),
  /** Show date in the theatre's time zone. */
  date: localDateSchema.optional(),
  status: z.enum(BOOKING_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
  cursor: z.string().min(1).max(200).optional(),
});
export type AdminBookingsQuery = z.infer<typeof adminBookingsQuerySchema>;
export type AdminBookingsQueryInput = z.input<typeof adminBookingsQuerySchema>;

const adminBookingShowSchema = z.object({
  id: z.string(),
  startsAt: isoDateTime,
  status: z.enum(SHOW_STATUSES),
  eventTitle: z.string(),
  venueId: z.string(),
  venueName: z.string(),
  hallName: z.string(),
  timezone: z.string(),
});

export const adminBookingListItemSchema = z.object({
  id: z.string(),
  bookingRef: z.string(),
  status: z.enum(BOOKING_STATUSES),
  customerEmail: z.string(),
  customerName: z.string(),
  show: adminBookingShowSchema,
  seatLabels: z.array(z.string()),
  total: moneySchema,
  createdAt: isoDateTime,
});
export type AdminBookingListItem = z.infer<typeof adminBookingListItemSchema>;

export const adminBookingPageSchema = pageSchema(adminBookingListItemSchema);
export type AdminBookingPage = z.infer<typeof adminBookingPageSchema>;

export const TIMELINE_KINDS = ['BOOKING', 'PAYMENT', 'REFUND', 'TICKET', 'ADMIN'] as const;

export const adminBookingDetailSchema = adminBookingListItemSchema.extend({
  customer: z.object({ id: z.string(), email: z.string(), fullName: z.string() }),
  contactEmail: z.string(),
  subtotal: moneySchema,
  discount: moneySchema,
  fees: moneySchema,
  tax: moneySchema,
  couponCode: z.string().nullable(),
  paymentDeadline: isoDateTime,
  confirmedAt: isoDateTime.nullable(),
  seats: z.array(
    z.object({
      seatId: z.string(),
      label: z.string(),
      category: z.string(),
      price: moneySchema,
      status: z.enum(['ACTIVE', 'RELEASED']),
    }),
  ),
  payments: z.array(
    z.object({
      id: z.string(),
      provider: z.enum(PAYMENT_PROVIDERS),
      providerPaymentId: z.string().nullable(),
      amount: moneySchema,
      status: z.enum(PAYMENT_STATUSES),
      failureMessage: z.string().nullable(),
      createdAt: isoDateTime,
      succeededAt: isoDateTime.nullable(),
    }),
  ),
  refunds: z.array(
    z.object({
      id: z.string(),
      paymentId: z.string(),
      amount: moneySchema,
      reason: z.string(),
      status: z.enum(['PENDING', 'SUBMITTED', 'SUCCEEDED', 'FAILED']),
      failureMessage: z.string().nullable(),
      createdAt: isoDateTime,
      succeededAt: isoDateTime.nullable(),
    }),
  ),
  tickets: z.array(
    z.object({
      id: z.string(),
      ticketCode: z.string(),
      seatLabel: z.string(),
      status: z.enum(TICKET_STATUSES),
      issuedAt: isoDateTime,
      usedAt: isoDateTime.nullable(),
      voidedAt: isoDateTime.nullable(),
      scans: z.array(
        z.object({
          result: z.enum(TICKET_SCAN_RESULTS),
          scannedAt: isoDateTime,
          deviceId: z.string(),
        }),
      ),
    }),
  ),
  /** What happened to the booking, oldest first: lifecycle events and admin actions. */
  timeline: z.array(
    z.object({
      at: isoDateTime,
      kind: z.enum(TIMELINE_KINDS),
      title: z.string(),
      detail: z.string().nullable(),
      actorEmail: z.string().nullable(),
    }),
  ),
  /** Whether "Refund booking" is possible now, and why not otherwise. */
  refundable: z.object({ allowed: z.boolean(), reason: z.string().nullable() }),
});
export type AdminBookingDetail = z.infer<typeof adminBookingDetailSchema>;

export const adminRefundRequestSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});
export type AdminRefundRequest = z.infer<typeof adminRefundRequestSchema>;

export const adminRefundResponseSchema = z.object({
  bookingId: z.string(),
  status: z.enum(BOOKING_STATUSES),
  refund: z.object({ id: z.string(), amount: moneySchema, status: z.string() }).nullable(),
});
export type AdminRefundResponse = z.infer<typeof adminRefundResponseSchema>;
