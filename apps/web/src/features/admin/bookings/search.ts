import {
  adminBookingsQuerySchema,
  BOOKING_STATUSES,
  type AdminBookingsQueryInput,
  type BookingStatus,
} from '@theatre-buddy/contracts';

/** The bookings search form, its URL form and its validation (pure, unit tested). */

export interface BookingSearch {
  ref: string;
  email: string;
  venueId: string;
  date: string;
  status: BookingStatus | '';
  showId: string;
}

const KEYS = ['ref', 'email', 'venueId', 'date', 'status', 'showId'] as const;

export function searchFromParams(params: URLSearchParams): BookingSearch {
  const status = params.get('status') ?? '';
  return {
    ref: params.get('ref') ?? '',
    email: params.get('email') ?? '',
    venueId: params.get('venueId') ?? '',
    date: params.get('date') ?? '',
    status: (BOOKING_STATUSES as readonly string[]).includes(status)
      ? (status as BookingStatus)
      : '',
    showId: params.get('showId') ?? '',
  };
}

export function searchToParams(search: BookingSearch): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of KEYS) {
    const value = search[key].trim();
    if (value) params.set(key, value);
  }
  return params;
}

/** The API query, validated with the API's own schema; field errors otherwise. */
export function toBookingsQuery(
  search: BookingSearch,
): { ok: true; query: AdminBookingsQueryInput } | { ok: false; errors: Record<string, string> } {
  const query: AdminBookingsQueryInput = {};
  if (search.ref.trim()) query.ref = search.ref.trim();
  if (search.email.trim()) query.email = search.email.trim();
  if (search.venueId) query.venueId = search.venueId;
  if (search.date) query.date = search.date;
  if (search.status) query.status = search.status;
  if (search.showId) query.showId = search.showId;
  const parsed = adminBookingsQuerySchema.safeParse(query);
  if (parsed.success) return { ok: true, query };
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0]);
    errors[key] ??=
      key === 'ref'
        ? 'Booking references have 6 to 12 letters and digits'
        : key === 'email'
          ? 'Enter at least 3 characters of the email'
          : issue.message;
  }
  return { ok: false, errors };
}

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  PENDING_PAYMENT: 'Awaiting payment',
  CONFIRMED: 'Confirmed',
  EXPIRED: 'Expired',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  REFUND_PENDING: 'Refund pending',
  REFUNDED: 'Refunded',
};
