import type { BookingStatus, CouponRejectionReason } from '@theatre-buddy/contracts';
import { ApiError } from '../../api/client';

/** Why a coupon was not applied, in the customer's words (docs/11 §9). */
export const COUPON_REASON_TEXT: Record<CouponRejectionReason, string> = {
  NOT_FOUND: 'We could not find that code. Check the spelling.',
  INACTIVE: 'This code is no longer active.',
  NOT_STARTED: 'This code is not valid yet.',
  EXPIRED: 'This code has expired.',
  WRONG_THEATRE: 'This code cannot be used at this theatre.',
  WRONG_MOVIE: 'This code cannot be used for this movie.',
  MIN_ORDER_NOT_MET: 'Your order is below the minimum for this code.',
  USAGE_LIMIT_REACHED: 'This code has been used up.',
};

export const STATUS_LABEL: Record<BookingStatus, string> = {
  PENDING_PAYMENT: 'Awaiting payment',
  CONFIRMED: 'Confirmed',
  EXPIRED: 'Expired',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  REFUND_PENDING: 'Refund in progress',
  REFUNDED: 'Refunded',
};

/** What happened to a booking that is no longer awaiting payment and is not confirmed. */
export const STATUS_EXPLANATION: Partial<Record<BookingStatus, string>> = {
  EXPIRED: 'The time to pay ran out, so the seats were released. Nothing was charged.',
  FAILED: 'This booking could not be completed. Nothing was charged.',
  CANCELLED: 'This booking was cancelled and the seats were released.',
  REFUND_PENDING:
    'Your money is on its way back. Refunds usually reach your account in 5–7 working days.',
  REFUNDED: 'This booking was refunded in full.',
};

/** A short, actionable message for a failed request. */
export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something unexpected happened. Try again.';
  if (error.code === 'NETWORK_ERROR') {
    return 'Could not reach Theatre Buddy. Check your connection and try again.';
  }
  return error.message;
}
