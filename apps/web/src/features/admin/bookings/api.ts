import {
  adminBookingDetailSchema,
  adminBookingPageSchema,
  adminRefundResponseSchema,
  IDEMPOTENCY_KEY_HEADER,
  type AdminBookingsQueryInput,
} from '@theatre-buddy/contracts';
import { apiRequest } from '../../../api/client';
import { toSearch } from '../shows/api';

/** Admin bookings: search, detail and refund (docs/04 §11, Phase 8B). */

type Signal = { signal?: AbortSignal };
const withSignal = ({ signal }: Signal) => (signal ? { signal } : {});
const enc = encodeURIComponent;

export const adminBookingKeys = {
  search: (query: AdminBookingsQueryInput) => ['admin', 'bookings', query] as const,
  all: ['admin', 'bookings'] as const,
  detail: (bookingId: string) => ['admin', 'booking', bookingId] as const,
};

export const searchBookings = (query: AdminBookingsQueryInput, options: Signal = {}) =>
  apiRequest(
    `/api/v1/admin/bookings${toSearch({ ...query })}`,
    adminBookingPageSchema,
    withSignal(options),
  );

export const fetchAdminBooking = (bookingId: string, options: Signal = {}) =>
  apiRequest(
    `/api/v1/admin/bookings/${enc(bookingId)}`,
    adminBookingDetailSchema,
    withSignal(options),
  );

/** Full refund. The key makes a retried submit (timeout, double click) refund only once. */
export const refundBooking = (bookingId: string, reason: string, idempotencyKey: string) =>
  apiRequest(`/api/v1/admin/bookings/${enc(bookingId)}/refund`, adminRefundResponseSchema, {
    method: 'POST',
    body: { reason },
    headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
  });
