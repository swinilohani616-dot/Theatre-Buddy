import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { quoteResponseSchema, type QuoteResponse } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { bookingKeys, createBooking, fetchHold, fetchQuote } from '../../api/bookings';
import { ApiError } from '../../api/client';
import { timed } from '../reservation/countdown';
import { errorText } from './messages';
import { bookingKeyFor, clearBookingKey } from './storage';

export type PayOutcome =
  | { kind: 'booked'; bookingId: string; confirmed: boolean }
  /** The server priced the order differently; the new quote is now shown. */
  | { kind: 'price-changed'; previousTotalMinor: number }
  | { kind: 'hold-expired' }
  /** A booking already exists for this hold (a second tab, or a retry). */
  | { kind: 'existing-booking'; bookingId: string }
  | { kind: 'error'; message: string };

const NETWORK_RETRIES = 2;
const isNetworkError = (error: unknown) =>
  error instanceof ApiError && error.code === 'NETWORK_ERROR';

/**
 * The checkout summary for one hold: the hold (for the countdown), the server's quote with an
 * optional coupon, and "Pay", which turns the hold into a booking. The Idempotency-Key is kept
 * per attempt, so a retry after a lost response returns the booking instead of failing.
 */
export function useCheckout(holdId: string) {
  const queryClient = useQueryClient();
  const [couponCode, setCouponCode] = useState<string | null>(null);

  const hold = useQuery({
    queryKey: bookingKeys.hold(holdId),
    queryFn: async ({ signal }) => timed(await fetchHold(holdId, { signal })),
    staleTime: 30_000,
  });
  const live = hold.data?.hold.status === 'ACTIVE';

  const quote = useQuery({
    queryKey: bookingKeys.quote(holdId, couponCode),
    queryFn: ({ signal }) => fetchQuote(holdId, couponCode, { signal }),
    enabled: live,
    // Keep showing the previous quote while a coupon is being checked.
    placeholderData: (previous) => previous,
  });

  const book = useMutation({
    mutationFn: (input: { total: number; code: string | null; key: string }) =>
      createBooking({ holdId, couponCode: input.code, quotedTotalMinor: input.total }, input.key),
    retry: (failures, error) => isNetworkError(error) && failures < NETWORK_RETRIES,
    retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 2_000),
  });

  async function pay(current: QuoteResponse): Promise<PayOutcome> {
    // Only send a coupon the server accepted; a rejected one is shown, not charged against.
    const code = current.coupon?.applied ? current.coupon.code : null;
    const total = current.total.amountMinor;
    const key = bookingKeyFor(holdId, code, total);
    try {
      const booking = await book.mutateAsync({ total, code, key });
      clearBookingKey(holdId);
      void queryClient.invalidateQueries({ queryKey: bookingKeys.mine });
      return {
        kind: 'booked',
        bookingId: booking.bookingId,
        confirmed: booking.status === 'CONFIRMED',
      };
    } catch (error) {
      // After a network failure the outcome is unknown: keep the key for the next try.
      if (!isNetworkError(error)) clearBookingKey(holdId);
      if (!(error instanceof ApiError)) return { kind: 'error', message: errorText(error) };
      switch (error.code) {
        case 'PRICE_CHANGED': {
          const fresh = quoteResponseSchema.safeParse(error.meta.quote);
          if (fresh.success) {
            queryClient.setQueryData(bookingKeys.quote(holdId, couponCode), fresh.data);
          } else {
            await queryClient.invalidateQueries({
              queryKey: bookingKeys.quote(holdId, couponCode),
            });
          }
          return { kind: 'price-changed', previousTotalMinor: total };
        }
        case 'HOLD_EXPIRED':
          return { kind: 'hold-expired' };
        case 'INVALID_STATE_TRANSITION': {
          const bookingId = error.meta.bookingId;
          if (typeof bookingId === 'string') return { kind: 'existing-booking', bookingId };
          return { kind: 'error', message: errorText(error) };
        }
        case 'COUPON_INVALID':
          // The coupon stopped applying (for example its last use was just taken): re-quote.
          await queryClient.invalidateQueries({ queryKey: bookingKeys.quote(holdId, couponCode) });
          return { kind: 'error', message: errorText(error) };
        default:
          return { kind: 'error', message: errorText(error) };
      }
    }
  }

  return {
    hold,
    quote,
    couponCode,
    applyCoupon: (code: string) => setCouponCode(code),
    removeCoupon: () => setCouponCode(null),
    pay,
    paying: book.isPending,
  };
}
