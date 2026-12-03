/**
 * Stable, machine-readable error codes returned in the `code` field of every
 * problem+json response (docs/04-api-specification.md §2).
 *
 * Clients branch on `code`, never on `title` or `detail` text. Codes are only
 * ever added, never renamed, within API v1.
 */
export const ERROR_CATALOG = {
  VALIDATION_FAILED: { status: 400, title: 'The request is not valid' },
  UNAUTHENTICATED: { status: 401, title: 'You need to sign in' },
  TOKEN_EXPIRED: { status: 401, title: 'Your session has expired' },
  FORBIDDEN: { status: 403, title: 'You do not have access to this resource' },
  NOT_FOUND: { status: 404, title: 'The resource was not found' },
  METHOD_NOT_ALLOWED: { status: 405, title: 'This method is not allowed here' },
  CONFLICT: { status: 409, title: 'The request conflicts with the current state' },
  PAYLOAD_TOO_LARGE: { status: 413, title: 'The request body is too large' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, title: 'The request content type is not supported' },
  RATE_LIMITED: { status: 429, title: 'Too many requests' },

  // Identity (docs/04 §3)
  EMAIL_TAKEN: { status: 409, title: 'An account with this email already exists' },
  INVALID_CREDENTIALS: { status: 401, title: 'The email or password is incorrect' },
  ACCOUNT_LOCKED: { status: 423, title: 'This account is temporarily locked' },
  ACCOUNT_SUSPENDED: { status: 403, title: 'This account has been suspended' },
  REFRESH_INVALID: { status: 401, title: 'Your session is no longer valid' },
  SESSION_REVOKED: { status: 401, title: 'Your session was ended for your security' },

  // Catalog (docs/04 §4, §11)
  SLUG_TAKEN: { status: 409, title: 'This URL name is already in use' },
  NAME_TAKEN: { status: 409, title: 'This name is already in use' },
  HALL_OVERLAP: { status: 409, title: 'The hall already has a show at that time' },
  INVALID_STATE_TRANSITION: {
    status: 409,
    title: 'This action is not allowed in the current state',
  },
  PRICES_INCOMPLETE: { status: 422, title: 'Every seat category needs a price' },

  SHOW_NOT_ON_SALE: { status: 410, title: 'Tickets for this show are not on sale' },

  // Layouts (docs/05 §3.6)
  LAYOUT_INVALID: { status: 422, title: 'The seat layout has geometry problems' },
  LAYOUT_REQUIRED: { status: 422, title: 'The hall needs a published seat layout first' },
  LAYOUT_NOT_EDITABLE: { status: 409, title: 'Published layouts cannot be changed' },
  INTERNAL: { status: 500, title: 'An unexpected error occurred' },
  SERVICE_UNAVAILABLE: { status: 503, title: 'The service is temporarily unavailable' },

  // Seat holds (docs/04 §7, docs/07)
  SEAT_UNAVAILABLE: { status: 409, title: 'One or more seats are no longer available' },
  SEATS_NOT_IN_SHOW: { status: 422, title: 'One or more seats are not part of this show' },
  TOO_MANY_SEATS: { status: 422, title: 'Too many seats for one booking' },
  HOLD_LIMIT_REACHED: { status: 409, title: 'You already have seats reserved for this show' },
  HOLD_EXPIRED: { status: 409, title: 'Your seat reservation has expired' },
  EXTENSION_LIMIT: { status: 409, title: 'This reservation cannot be extended again' },
  IDEMPOTENCY_KEY_REQUIRED: { status: 400, title: 'An Idempotency-Key header is required' },
  IDEMPOTENCY_IN_PROGRESS: {
    status: 409,
    title: 'A request with this Idempotency-Key is still being processed',
  },
  IDEMPOTENCY_KEY_REUSED: {
    status: 422,
    title: 'This Idempotency-Key was already used for a different request',
  },
  // Checkout, payments and tickets (docs/04 §8–§10)
  PRICE_CHANGED: { status: 409, title: 'The price changed since you saw it' },
  COUPON_INVALID: { status: 422, title: 'This coupon cannot be used for this booking' },
  CANCELLATION_WINDOW_CLOSED: {
    status: 409,
    title: 'This booking can no longer be cancelled',
  },
  PAYMENT_PROVIDER_ERROR: {
    status: 502,
    title: 'The payment provider could not be reached',
  },
  WEBHOOK_SIGNATURE_INVALID: { status: 400, title: 'The webhook signature is not valid' },
  // Phase 8C: admin user management (docs/04 §11)
  CANNOT_CHANGE_OWN_ACCOUNT: {
    status: 409,
    title: 'You cannot demote or suspend your own account',
  },
  LAST_PLATFORM_ADMIN: {
    status: 409,
    title: 'The last active platform admin cannot be demoted or suspended',
  },
} as const satisfies Record<string, { status: number; title: string }>;

export type ErrorCode = keyof typeof ERROR_CATALOG;

export const ERROR_CODES = Object.keys(ERROR_CATALOG) as ErrorCode[];

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_CATALOG, value);
}

/** Maps an HTTP status to the generic error code used when no specific code applies. */
export function errorCodeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return 'VALIDATION_FAILED';
    case 401:
      return 'UNAUTHENTICATED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 405:
      return 'METHOD_NOT_ALLOWED';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 415:
      return 'UNSUPPORTED_MEDIA_TYPE';
    case 429:
      return 'RATE_LIMITED';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return status >= 500 ? 'INTERNAL' : 'VALIDATION_FAILED';
  }
}
