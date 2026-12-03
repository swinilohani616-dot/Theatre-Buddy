import {
  bookingDetailSchema,
  cancelBookingResponseSchema,
  createBookingResponseSchema,
  fakePaymentCompleteResponseSchema,
  holdSchema,
  IDEMPOTENCY_KEY_HEADER,
  myBookingsResponseSchema,
  paymentIntentResponseSchema,
  paymentStatusResponseSchema,
  quoteResponseSchema,
  ticketListResponseSchema,
  type FakePaymentOutcome,
} from '@theatre-buddy/contracts';
import { apiBlob, apiRequest } from './client';

/** Checkout, bookings, payments and tickets (docs/04 §8–§10). */

type Signal = { signal?: AbortSignal };
const enc = encodeURIComponent;
const withSignal = ({ signal }: Signal) => (signal ? { signal } : {});

/** TanStack Query keys: one place, so invalidation stays consistent. */
export const bookingKeys = {
  hold: (holdId: string) => ['hold', holdId] as const,
  quote: (holdId: string, couponCode: string | null) => ['quote', holdId, couponCode] as const,
  detail: (bookingId: string) => ['booking', bookingId] as const,
  tickets: (bookingId: string) => ['booking', bookingId, 'tickets'] as const,
  latestPayment: (bookingId: string) => ['booking', bookingId, 'payment'] as const,
  paymentIntent: (bookingId: string, key: string) =>
    ['booking', bookingId, 'payment-intent', key] as const,
  mine: ['my-bookings'] as const,
};

export const fetchHold = (holdId: string, options: Signal = {}) =>
  apiRequest(`/api/v1/holds/${enc(holdId)}`, holdSchema, withSignal(options));

export const fetchQuote = (holdId: string, couponCode: string | null, options: Signal = {}) =>
  apiRequest('/api/v1/bookings/quote', quoteResponseSchema, {
    method: 'POST',
    body: { holdId, ...(couponCode && { couponCode }) },
    ...withSignal(options),
  });

export const createBooking = (
  input: { holdId: string; couponCode: string | null; quotedTotalMinor: number },
  idempotencyKey: string,
) =>
  apiRequest('/api/v1/bookings', createBookingResponseSchema, {
    method: 'POST',
    body: {
      holdId: input.holdId,
      quotedTotalMinor: input.quotedTotalMinor,
      ...(input.couponCode && { couponCode: input.couponCode }),
    },
    headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
  });

export const fetchBooking = (bookingId: string, options: Signal = {}) =>
  apiRequest(`/api/v1/bookings/${enc(bookingId)}`, bookingDetailSchema, withSignal(options));

export const fetchMyBookings = (
  cursor: string | null,
  options: Signal & { limit?: number } = {},
) => {
  const params = new URLSearchParams({ limit: String(options.limit ?? 10) });
  if (cursor) params.set('cursor', cursor);
  return apiRequest(`/api/v1/me/bookings?${params}`, myBookingsResponseSchema, withSignal(options));
};

export const cancelBooking = (bookingId: string, idempotencyKey: string) =>
  apiRequest(`/api/v1/bookings/${enc(bookingId)}/cancel`, cancelBookingResponseSchema, {
    method: 'POST',
    headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
  });

export const createPayment = (bookingId: string, idempotencyKey: string) =>
  apiRequest(`/api/v1/bookings/${enc(bookingId)}/payments`, paymentIntentResponseSchema, {
    method: 'POST',
    headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
  });

export const fetchLatestPayment = (bookingId: string, options: Signal = {}) =>
  apiRequest(
    `/api/v1/bookings/${enc(bookingId)}/payments/latest`,
    paymentStatusResponseSchema,
    withSignal(options),
  );

export const confirmPaymentReturn = (bookingId: string) =>
  apiRequest(
    `/api/v1/bookings/${enc(bookingId)}/payments/confirm-return`,
    paymentStatusResponseSchema,
    { method: 'POST' },
  );

/** Development only (PAYMENT_PROVIDER=FAKE): the simulated payment page's buttons. */
export const completeFakePayment = (paymentId: string, outcome: FakePaymentOutcome) =>
  apiRequest(
    `/api/v1/payments/fake/${enc(paymentId)}/complete`,
    fakePaymentCompleteResponseSchema,
    { method: 'POST', body: { outcome } },
  );

export const fetchTickets = (bookingId: string, options: Signal = {}) =>
  apiRequest(
    `/api/v1/bookings/${enc(bookingId)}/tickets`,
    ticketListResponseSchema,
    withSignal(options),
  );

/** The ticket's QR code as an SVG blob (owner only, so it is fetched with the access token). */
export const fetchTicketQr = (ticketId: string, options: Signal = {}) =>
  apiBlob(`/api/v1/tickets/${enc(ticketId)}/qr.svg`, options);
