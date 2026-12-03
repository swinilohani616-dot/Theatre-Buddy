import { z } from 'zod';
import { moneySchema } from './money.js';

/*
 * Checkout, bookings, payments and tickets (docs/04 §8–§10, docs/07 §3.3 and §7, docs/08 §5).
 */

/** docs/03 `booking_status`. FAILED exists in the enum but no transition reaches it (docs/07 §3.3). */
export const BOOKING_STATUSES = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'EXPIRED',
  'FAILED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** docs/03 `payments.status`: our own states; provider adapters map into these. */
export const PAYMENT_STATUSES = [
  'CREATED',
  'REQUIRES_ACTION',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_PROVIDERS = ['STRIPE', 'RAZORPAY', 'FAKE'] as const;
export type PaymentProviderName = (typeof PAYMENT_PROVIDERS)[number];

export const TICKET_STATUSES = ['VALID', 'VOID', 'USED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** docs/03 `ticket_scans.result`. */
export const TICKET_SCAN_RESULTS = [
  'ACCEPTED',
  'ALREADY_USED',
  'VOID',
  'WRONG_SHOW',
  'BAD_SIGNATURE',
] as const;
export type TicketScanResult = (typeof TICKET_SCAN_RESULTS)[number];

/** Why a coupon was not applied to a quote. */
export const COUPON_REJECTION_REASONS = [
  'NOT_FOUND',
  'INACTIVE',
  'NOT_STARTED',
  'EXPIRED',
  'WRONG_THEATRE',
  'WRONG_MOVIE',
  'MIN_ORDER_NOT_MET',
  'USAGE_LIMIT_REACHED',
] as const;
export type CouponRejectionReason = (typeof COUPON_REJECTION_REASONS)[number];

/**
 * Coupon codes are case-insensitive (`citext` in docs/03), so they are normalised to upper case.
 */
export const couponCodeSchema = z
  .string()
  .trim()
  .min(3)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, digits, "-" or "_"')
  .transform((code) => code.toUpperCase());

/** Human-friendly booking reference: Crockford base32 (no I, L, O, U), docs/03 `booking_ref`. */
export const bookingRefSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{6,12}$/);

// --- Quote (POST /bookings/quote) ---

export const quoteRequestSchema = z.object({
  holdId: z.uuid(),
  couponCode: couponCodeSchema.optional(),
});
export type QuoteRequest = z.infer<typeof quoteRequestSchema>;
export type QuoteRequestInput = z.input<typeof quoteRequestSchema>;

export const quoteLineSchema = z.object({
  seatId: z.string(),
  label: z.string(),
  /** Seat category name as the theatre shows it, e.g. "Premium". */
  category: z.string(),
  price: moneySchema,
});
export type QuoteLine = z.infer<typeof quoteLineSchema>;

export const quoteCouponSchema = z.discriminatedUnion('applied', [
  z.object({ code: z.string(), applied: z.literal(true) }),
  z.object({
    code: z.string(),
    applied: z.literal(false),
    reason: z.enum(COUPON_REJECTION_REASONS),
  }),
]);
export type QuoteCoupon = z.infer<typeof quoteCouponSchema>;

export const quoteResponseSchema = z.object({
  lines: z.array(quoteLineSchema).min(1),
  subtotal: moneySchema,
  discount: moneySchema,
  fees: moneySchema,
  tax: moneySchema,
  total: moneySchema,
  /** null when no coupon code was sent. */
  coupon: quoteCouponSchema.nullable(),
});
export type QuoteResponse = z.infer<typeof quoteResponseSchema>;

// --- Create booking (POST /bookings) ---

export const bookingContactSchema = z.object({
  email: z.email().max(254),
  phone: z
    .string()
    .regex(/^\+?[0-9 ()-]{7,20}$/)
    .optional(),
});
export type BookingContact = z.infer<typeof bookingContactSchema>;

export const createBookingRequestSchema = z.object({
  holdId: z.uuid(),
  couponCode: couponCodeSchema.optional(),
  /** The total the customer saw. The server recomputes; a mismatch is 409 PRICE_CHANGED. */
  quotedTotalMinor: z.number().int().nonnegative(),
  /** Required for guests; signed-in customers default to their account email. */
  contact: bookingContactSchema.optional(),
});
export type CreateBookingRequest = z.infer<typeof createBookingRequestSchema>;
export type CreateBookingRequestInput = z.input<typeof createBookingRequestSchema>;

export const createBookingResponseSchema = z.object({
  bookingId: z.string(),
  bookingRef: bookingRefSchema,
  status: z.enum(BOOKING_STATUSES),
  total: moneySchema,
  paymentDeadline: z.iso.datetime({ offset: true }),
});
export type CreateBookingResponse = z.infer<typeof createBookingResponseSchema>;

// --- Cancellation policy ---

/**
 * Cancellation policy (docs/04 §8): an unpaid booking can always be cancelled (the seats are
 * released); a confirmed booking can be cancelled for a full refund until
 * CANCELLATION_CUTOFF_MINUTES before the show starts.
 */
export const CANCELLATION_CUTOFF_MINUTES = 120;

export const CANCELLATION_BLOCKED_REASONS = [
  'WINDOW_CLOSED',
  'NOT_CANCELLABLE',
  'PAYMENT_IN_PROGRESS',
] as const;
export type CancellationBlockedReason = (typeof CANCELLATION_BLOCKED_REASONS)[number];

export const cancellationInfoSchema = z.object({
  allowed: z.boolean(),
  /** Why cancelling is not possible; null when it is. */
  blockedReason: z.enum(CANCELLATION_BLOCKED_REASONS).nullable(),
  /** Last moment a confirmed booking can be cancelled; null for unpaid or ended bookings. */
  deadline: z.iso.datetime({ offset: true }).nullable(),
  /** Amount refunded if cancelled now; null when nothing was paid. */
  refund: moneySchema.nullable(),
});
export type CancellationInfo = z.infer<typeof cancellationInfoSchema>;

// --- Booking detail (GET /bookings/{id}) ---

export const bookingTicketSummarySchema = z.object({
  ticketId: z.string(),
  seatLabel: z.string(),
  status: z.enum(TICKET_STATUSES),
});

export const bookingDetailSchema = z.object({
  bookingId: z.string(),
  bookingRef: bookingRefSchema,
  status: z.enum(BOOKING_STATUSES),
  show: z.object({
    id: z.string(),
    startsAt: z.iso.datetime({ offset: true }),
    eventTitle: z.string(),
    venueName: z.string(),
    hallName: z.string(),
    /** IANA zone of the theatre, for displaying the show time. */
    timezone: z.string(),
  }),
  seats: z.array(z.object({ label: z.string(), category: z.string(), price: moneySchema })),
  subtotal: moneySchema,
  discount: moneySchema,
  fees: moneySchema,
  tax: moneySchema,
  total: moneySchema,
  /** Set while the booking is PENDING_PAYMENT. */
  paymentDeadline: z.iso.datetime({ offset: true }).nullable(),
  /** Latest payment attempt, or null before the first one. */
  payment: z
    .object({ status: z.enum(PAYMENT_STATUSES), provider: z.enum(PAYMENT_PROVIDERS) })
    .nullable(),
  tickets: z.array(bookingTicketSummarySchema),
  createdAt: z.iso.datetime({ offset: true }),
  /** The coupon applied at checkout, if any. */
  coupon: z.object({ code: z.string() }).nullable(),
  /** What "Cancel booking" would do right now (docs/04 §8, cancellation policy). */
  cancellation: cancellationInfoSchema,
});
export type BookingDetail = z.infer<typeof bookingDetailSchema>;

// --- Cancel (POST /bookings/{id}/cancel) ---

export const cancelBookingResponseSchema = z.object({
  status: z.enum(BOOKING_STATUSES),
  refund: moneySchema.nullable(),
});
export type CancelBookingResponse = z.infer<typeof cancelBookingResponseSchema>;

// --- Payments (POST /bookings/{id}/payments) ---

/**
 * What the browser must do to complete a payment.
 * - SDK_CHECKOUT: open the provider's payment UI (Stripe Payment Element: `publicKey` is the
 *   publishable key and `clientSecret` the PaymentIntent client secret).
 * - REDIRECT: send the browser to `redirectUrl` (hosted payment page or 3-D Secure).
 */
export const clientActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('SDK_CHECKOUT'),
    providerOrderId: z.string(),
    publicKey: z.string(),
    clientSecret: z.string().nullable(),
    redirectUrl: z.null(),
  }),
  z.object({
    type: z.literal('REDIRECT'),
    providerOrderId: z.string(),
    publicKey: z.null(),
    clientSecret: z.null(),
    redirectUrl: z.url(),
  }),
]);
export type ClientAction = z.infer<typeof clientActionSchema>;

export const paymentIntentResponseSchema = z.object({
  paymentId: z.string(),
  provider: z.enum(PAYMENT_PROVIDERS),
  status: z.enum(PAYMENT_STATUSES),
  clientAction: clientActionSchema,
  amount: moneySchema,
});
export type PaymentIntentResponse = z.infer<typeof paymentIntentResponseSchema>;

/** GET /bookings/{id}/payments/latest: what the pending screen polls. */
export const paymentStatusResponseSchema = z.object({
  paymentId: z.string(),
  provider: z.enum(PAYMENT_PROVIDERS),
  status: z.enum(PAYMENT_STATUSES),
  amount: moneySchema,
  bookingStatus: z.enum(BOOKING_STATUSES),
  /** Safe to show: e.g. "Your card was declined." */
  failureMessage: z.string().nullable(),
});
export type PaymentStatusResponse = z.infer<typeof paymentStatusResponseSchema>;

// --- Tickets (docs/04 §10) ---

export const ticketListItemSchema = z.object({
  ticketId: z.string(),
  seatLabel: z.string(),
  category: z.string(),
  status: z.enum(TICKET_STATUSES),
  /** Signed token encoded in the QR: `v1.<payload>.<signature>` (docs/08 §5). */
  qr: z.string().startsWith('v1.'),
  /** Relative URL of the QR image (`/tickets/{id}/qr.svg`). */
  qrSvgUrl: z.string(),
});
export type TicketListItem = z.infer<typeof ticketListItemSchema>;

export const ticketListResponseSchema = z.object({
  bookingId: z.string(),
  bookingRef: bookingRefSchema,
  tickets: z.array(ticketListItemSchema),
});
export type TicketListResponse = z.infer<typeof ticketListResponseSchema>;

/** Tokens are about 230 characters; the cap stops oversized input before any parsing. */
export const MAX_TICKET_TOKEN_LENGTH = 512;

export const ticketVerifyRequestSchema = z.object({
  qr: z.string().trim().min(1).max(MAX_TICKET_TOKEN_LENGTH),
  showId: z.uuid(),
  deviceId: z.string().trim().min(1).max(64),
});
export type TicketVerifyRequest = z.infer<typeof ticketVerifyRequestSchema>;

/** Always 200: the scanner displays every result (docs/04 §10). */
export const ticketVerifyResponseSchema = z.object({
  result: z.enum(TICKET_SCAN_RESULTS),
  /** Present whenever the signature was valid. */
  seatLabel: z.string().nullable(),
  bookingRef: z.string().nullable(),
  scannedAt: z.iso.datetime({ offset: true }),
  /** For ALREADY_USED: when the ticket was first scanned. */
  firstScannedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type TicketVerifyResponse = z.infer<typeof ticketVerifyResponseSchema>;

// --- Booking history (GET /me/bookings) ---

export const bookingListItemSchema = z.object({
  bookingId: z.string(),
  bookingRef: bookingRefSchema,
  status: z.enum(BOOKING_STATUSES),
  show: z.object({
    id: z.string(),
    startsAt: z.iso.datetime({ offset: true }),
    eventTitle: z.string(),
    posterUrl: z.string().nullable(),
    venueName: z.string(),
    hallName: z.string(),
    timezone: z.string(),
  }),
  seatLabels: z.array(z.string()),
  total: moneySchema,
  /** Set while the booking is PENDING_PAYMENT. */
  paymentDeadline: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type BookingListItem = z.infer<typeof bookingListItemSchema>;

export const myBookingsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).max(200).optional(),
});
export type MyBookingsQuery = z.infer<typeof myBookingsQuerySchema>;

export const myBookingsResponseSchema = z.object({
  items: z.array(bookingListItemSchema),
  nextCursor: z.string().nullable(),
});
export type MyBookingsResponse = z.infer<typeof myBookingsResponseSchema>;

// --- Webhooks (POST /payments/webhooks/{provider}) ---

export const webhookAckSchema = z.object({
  received: z.literal(true),
  /** True when this provider event id was already stored (a retry): nothing more happens. */
  duplicate: z.boolean(),
});
export type WebhookAck = z.infer<typeof webhookAckSchema>;

// --- FAKE provider page (development only, PAYMENT_PROVIDER=FAKE) ---

/** What the FAKE payment page's buttons do: pay successfully, or have the card declined. */
export const FAKE_PAYMENT_OUTCOMES = ['SUCCEED', 'DECLINE'] as const;
export type FakePaymentOutcome = (typeof FAKE_PAYMENT_OUTCOMES)[number];

export const fakePaymentCompleteRequestSchema = z.object({
  outcome: z.enum(FAKE_PAYMENT_OUTCOMES),
});
export type FakePaymentCompleteRequest = z.infer<typeof fakePaymentCompleteRequestSchema>;

export const fakePaymentCompleteResponseSchema = z.object({
  paymentId: z.string(),
  status: z.enum(PAYMENT_STATUSES),
});
export type FakePaymentCompleteResponse = z.infer<typeof fakePaymentCompleteResponseSchema>;
