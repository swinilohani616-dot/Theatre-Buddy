import type {
  CreateBookingRequest,
  CreateBookingResponse,
  QuoteRequest,
  QuoteResponse,
} from '@theatre-buddy/contracts';
import type pg from 'pg';
import { isPgError, PG } from '../../../platform/database/pg-errors.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import {
  abandonIdempotent,
  beginIdempotent,
  completeIdempotent,
  inReservationTransaction,
  lockHoldForCheckout,
  moveHoldToCheckout,
  ownerKeyOf,
  requestHash,
  type CheckoutHold,
  type TxClient,
} from '../../reservations/index.js';
import {
  HOLD_LIFETIME_CAP_SECONDS,
  PAYMENT_WINDOW_SECONDS,
  WEBHOOK_GRACE_SECONDS,
} from '../domain/checkout-timing.js';
import { calculatePrice, toQuoteResponse, type PriceBreakdown } from '../domain/pricing.js';
import {
  bookingIdForHold,
  insertBooking,
  insertBookingSeats,
  publishBookingStatus,
} from '../infrastructure/bookings.repo.js';
import {
  insertCouponRedemption,
  loadCoupon,
  loadShowPricing,
  type LoadedCoupon,
} from '../infrastructure/pricing.repo.js';
import { confirmPendingBooking, type ConfirmDeps } from './booking-transitions.js';

const seatsBusy = () =>
  new DomainError('SEAT_UNAVAILABLE', {
    detail: 'Those seats are being changed by another request right now. Try again in a moment.',
    meta: { unavailableSeatIds: [] },
  });

/** Locks the hold and prices it, with the coupon (locked too when checking out). */
async function priceHold(
  client: TxClient,
  input: { holdId: string; userId: string; couponCode?: string | undefined; lockCoupon: boolean },
): Promise<{ hold: CheckoutHold; price: PriceBreakdown; coupon: LoadedCoupon | null }> {
  const hold = await lockHoldForCheckout(client, { holdId: input.holdId, userId: input.userId });
  const pricing = await loadShowPricing(client, hold);
  const coupon = input.couponCode
    ? await loadCoupon(client, input.couponCode, {
        ownerKey: ownerKeyOf(input.userId),
        lock: input.lockCoupon,
      })
    : null;
  const price = calculatePrice(
    pricing.seats,
    pricing.context,
    input.couponCode ? { code: input.couponCode, rules: coupon?.rules ?? null } : undefined,
  );
  // calculatePrice keeps the seat order; attach the category ids for the booking snapshot.
  return { hold: { ...hold, seats: pricing.seats }, price, coupon };
}

/**
 * HOLD_EXPIRED on a hold that already became a booking means "you have already checked out":
 * report the booking so the client can continue to payment.
 */
async function explainEndedHold(pool: pg.Pool, holdId: string, error: unknown): Promise<never> {
  if (error instanceof DomainError && error.code === 'HOLD_EXPIRED') {
    const bookingId = await bookingIdForHold(pool, holdId);
    if (bookingId) {
      throw new DomainError('INVALID_STATE_TRANSITION', {
        detail: 'These seats are already in a booking. Continue to payment from there.',
        meta: { bookingId },
      });
    }
  }
  throw error;
}

/** POST /bookings/quote (docs/04 §8): prices the caller's hold; creates nothing. */
export async function quoteHold(
  pool: pg.Pool,
  input: QuoteRequest & { userId: string },
): Promise<QuoteResponse> {
  try {
    const { price } = await inReservationTransaction(
      pool,
      (client) => priceHold(client, { ...input, lockCoupon: false }),
      { onLockTimeout: seatsBusy },
    );
    return toQuoteResponse(price);
  } catch (error) {
    return explainEndedHold(pool, input.holdId, error);
  }
}

export interface CreateBookingInput extends CreateBookingRequest {
  userId: string;
  /** The account email, used when the request has no contact. */
  accountEmail: string;
  idempotencyKey: string;
}

export interface CreateBookingResult {
  status: number;
  body: CreateBookingResponse;
  replayed: boolean;
}

/**
 * POST /bookings (docs/07 §6): one transaction turns the caller's ACTIVE hold into a
 * PENDING_PAYMENT booking. Lock order: hold → seats (lockHoldForCheckout) → coupon.
 * The price is recomputed on the server; a total different from what the customer saw is
 * 409 PRICE_CHANGED with the new quote. A booking that costs nothing (for example a 100 %
 * coupon) is confirmed in the same transaction: no payment provider is involved.
 */
export async function createBooking(
  pool: pg.Pool,
  deps: ConfirmDeps,
  input: CreateBookingInput,
): Promise<CreateBookingResult> {
  const ownerKey = ownerKeyOf(input.userId);
  const hash = requestHash({
    op: 'create-booking',
    holdId: input.holdId,
    couponCode: input.couponCode ?? null,
    quotedTotalMinor: input.quotedTotalMinor,
    contact: input.contact ?? null,
  });
  const begun = await beginIdempotent(pool, ownerKey, input.idempotencyKey, hash);
  if (begun.kind === 'replay') {
    return { status: begun.status, body: begun.body as CreateBookingResponse, replayed: true };
  }

  try {
    const body = await inReservationTransaction(
      pool,
      async (client) => {
        const { hold, price, coupon } = await priceHold(client, { ...input, lockCoupon: true });
        if (price.coupon && !price.coupon.applied) {
          throw new DomainError('COUPON_INVALID', {
            detail: 'This coupon cannot be used for this booking.',
            meta: { reason: price.coupon.reason, quote: toQuoteResponse(price) },
          });
        }
        if (price.totalMinor !== input.quotedTotalMinor) {
          throw new DomainError('PRICE_CHANGED', {
            detail: 'The price changed since you saw it. Check the new total.',
            meta: { quote: toQuoteResponse(price) },
          });
        }

        // Payment deadline: 7 minutes from now, never past 20 minutes after the hold began.
        const { rows } = await client.query<{ deadline: Date }>(
          `SELECT least(now() + make_interval(secs => $1),
                        $2::timestamptz + make_interval(secs => $3)) AS deadline`,
          [PAYMENT_WINDOW_SECONDS, hold.createdAt, HOLD_LIFETIME_CAP_SECONDS],
        );
        const paymentDeadline = rows[0]!.deadline;

        let booking = await insertBooking(client, {
          showId: hold.showId,
          holdId: hold.holdId,
          userId: input.userId,
          contactEmail: input.contact?.email ?? input.accountEmail,
          contactPhone: input.contact?.phone ?? null,
          price,
          couponId: price.coupon?.applied ? coupon!.id : null,
          paymentDeadline,
        });
        const categoryIds = new Map(hold.seats.map((s) => [s.seatId, s.categoryId]));
        await insertBookingSeats(
          client,
          booking,
          price.lines.map((line) => ({
            ...line,
            categoryId: categoryIds.get(line.seatId)!,
          })),
        );
        if (price.coupon?.applied) {
          await insertCouponRedemption(client, {
            couponId: coupon!.id,
            bookingId: booking.id,
            ownerKey,
          });
        }
        await moveHoldToCheckout(client, {
          holdId: hold.holdId,
          paymentDeadline,
          graceSeconds: WEBHOOK_GRACE_SECONDS,
        });
        await publishBookingStatus(client, booking, 'booking.created');

        if (booking.totalMinor === 0) {
          const confirmed = await confirmPendingBooking(client, deps, booking);
          // The hold was locked and checked above, so its seats cannot be gone.
          if (!confirmed) throw new Error('Zero-total booking could not take its seats');
          booking = confirmed;
        }

        const response: CreateBookingResponse = {
          bookingId: booking.id,
          bookingRef: booking.bookingRef,
          status: booking.status,
          total: { amountMinor: booking.totalMinor, currency: booking.currency },
          paymentDeadline: booking.paymentDeadline.toISOString(),
        };
        await completeIdempotent(client, ownerKey, input.idempotencyKey, 201, response);
        return response;
      },
      { onLockTimeout: seatsBusy },
    );
    return { status: 201, body, replayed: false };
  } catch (error) {
    await abandonIdempotent(pool, ownerKey, input.idempotencyKey).catch(() => undefined);
    if (isPgError(error, PG.UNIQUE_VIOLATION, 'booking_seats_one_active')) {
      // An earlier customer's booking still lists these seats: their payment window has
      // ended but the expiry job has not released it yet (it runs every 30 s).
      throw new DomainError('SEAT_UNAVAILABLE', {
        detail: 'A previous booking for these seats is still being closed. Try again shortly.',
        meta: { unavailableSeatIds: [] },
        cause: error,
      });
    }
    return explainEndedHold(pool, input.holdId, error);
  }
}
