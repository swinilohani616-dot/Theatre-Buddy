import { describe, expect, it } from 'vitest';
import {
  ERROR_CATALOG,
  bookingDetailSchema,
  clientActionSchema,
  createBookingRequestSchema,
  createBookingResponseSchema,
  fakePaymentCompleteRequestSchema,
  myBookingsQuerySchema,
  myBookingsResponseSchema,
  paymentIntentResponseSchema,
  quoteRequestSchema,
  quoteResponseSchema,
  ticketListResponseSchema,
  ticketVerifyRequestSchema,
  ticketVerifyResponseSchema,
} from './index.js';

const ID = '0193b2a4-7c1e-7a3b-9f00-1234567890ab';
const inr = (amountMinor: number) => ({ amountMinor, currency: 'INR' });

describe('checkout error codes', () => {
  it('adds the Phase 7 codes with the statuses from docs/04 §2', () => {
    expect(ERROR_CATALOG.PRICE_CHANGED.status).toBe(409);
    expect(ERROR_CATALOG.COUPON_INVALID.status).toBe(422);
    expect(ERROR_CATALOG.CANCELLATION_WINDOW_CLOSED.status).toBe(409);
    expect(ERROR_CATALOG.PAYMENT_PROVIDER_ERROR.status).toBe(502);
    expect(ERROR_CATALOG.WEBHOOK_SIGNATURE_INVALID.status).toBe(400);
  });
});

describe('quote', () => {
  it('normalises coupon codes to upper case and trims them', () => {
    expect(quoteRequestSchema.parse({ holdId: ID, couponCode: ' weekend10 ' })).toEqual({
      holdId: ID,
      couponCode: 'WEEKEND10',
    });
  });

  it('rejects malformed coupon codes and hold ids', () => {
    expect(quoteRequestSchema.safeParse({ holdId: ID, couponCode: 'a b' }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ holdId: ID, couponCode: 'X' }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ holdId: 'nope' }).success).toBe(false);
  });

  it('accepts the docs/04 §8 example response', () => {
    const response = {
      lines: [{ seatId: ID, label: 'G9', category: 'Premium', price: inr(35000) }],
      subtotal: inr(175000),
      discount: inr(17500),
      fees: inr(5000),
      tax: inr(28350),
      total: inr(190850),
      coupon: { code: 'WEEKEND10', applied: true },
    };
    expect(quoteResponseSchema.parse(response)).toEqual(response);
  });

  it('requires a reason when a coupon was not applied', () => {
    const base = {
      lines: [{ seatId: ID, label: 'G9', category: 'Premium', price: inr(35000) }],
      subtotal: inr(35000),
      discount: inr(0),
      fees: inr(0),
      tax: inr(0),
      total: inr(35000),
    };
    expect(
      quoteResponseSchema.safeParse({ ...base, coupon: { code: 'X1Y', applied: false } }).success,
    ).toBe(false);
    expect(
      quoteResponseSchema.safeParse({
        ...base,
        coupon: { code: 'X1Y', applied: false, reason: 'EXPIRED' },
      }).success,
    ).toBe(true);
    expect(quoteResponseSchema.safeParse({ ...base, coupon: null }).success).toBe(true);
  });

  it('rejects negative or fractional amounts', () => {
    expect(
      quoteResponseSchema.safeParse({
        lines: [{ seatId: ID, label: 'G9', category: 'Premium', price: inr(-1) }],
        subtotal: inr(0),
        discount: inr(0),
        fees: inr(0),
        tax: inr(0.5),
        total: inr(0),
        coupon: null,
      }).success,
    ).toBe(false);
  });
});

describe('create booking', () => {
  it('accepts the docs/04 example and makes contact optional', () => {
    const parsed = createBookingRequestSchema.parse({
      holdId: ID,
      couponCode: 'weekend10',
      quotedTotalMinor: 190850,
      contact: { email: 'a@b.com' },
    });
    expect(parsed.couponCode).toBe('WEEKEND10');
    expect(createBookingRequestSchema.safeParse({ holdId: ID, quotedTotalMinor: 0 }).success).toBe(
      true,
    );
  });

  it('rejects a missing or fractional quoted total and a bad email', () => {
    expect(createBookingRequestSchema.safeParse({ holdId: ID }).success).toBe(false);
    expect(
      createBookingRequestSchema.safeParse({ holdId: ID, quotedTotalMinor: 10.5 }).success,
    ).toBe(false);
    expect(
      createBookingRequestSchema.safeParse({
        holdId: ID,
        quotedTotalMinor: 1,
        contact: { email: 'not-an-email' },
      }).success,
    ).toBe(false);
  });

  it('validates the response, including the Crockford booking reference', () => {
    const response = {
      bookingId: ID,
      bookingRef: 'TB7K3M9Q',
      status: 'PENDING_PAYMENT',
      total: inr(190850),
      paymentDeadline: '2026-12-20T13:12:11Z',
    };
    expect(createBookingResponseSchema.parse(response)).toEqual(response);
    // I, L, O and U are excluded from Crockford base32.
    expect(
      createBookingResponseSchema.safeParse({ ...response, bookingRef: 'TBOK3M9Q' }).success,
    ).toBe(false);
    expect(createBookingResponseSchema.safeParse({ ...response, status: 'PAID' }).success).toBe(
      false,
    );
  });
});

describe('booking detail', () => {
  it('accepts a confirmed booking with tickets', () => {
    const detail = {
      bookingId: ID,
      bookingRef: 'TB7K3M9Q',
      status: 'CONFIRMED',
      show: {
        id: ID,
        startsAt: '2026-12-20T14:30:00Z',
        eventTitle: 'The Long Night',
        venueName: 'Galaxy',
        hallName: 'Audi 3',
        timezone: 'Asia/Kolkata',
      },
      seats: [{ label: 'G9', category: 'Premium', price: inr(35000) }],
      subtotal: inr(35000),
      discount: inr(0),
      fees: inr(0),
      tax: inr(0),
      total: inr(35000),
      paymentDeadline: null,
      payment: { status: 'SUCCEEDED', provider: 'STRIPE' },
      tickets: [{ ticketId: ID, seatLabel: 'G9', status: 'VALID' }],
      createdAt: '2026-12-20T13:02:11Z',
      coupon: null,
      cancellation: {
        allowed: true,
        blockedReason: null,
        deadline: '2026-12-20T12:30:00Z',
        refund: inr(35000),
      },
    };
    expect(bookingDetailSchema.parse(detail)).toEqual(detail);
    expect(bookingDetailSchema.safeParse({ ...detail, payment: null }).success).toBe(true);
  });
});

describe('payments', () => {
  it('accepts both client action kinds and rejects inconsistent ones', () => {
    expect(
      clientActionSchema.safeParse({
        type: 'SDK_CHECKOUT',
        providerOrderId: 'pi_123',
        publicKey: 'pk_test_123',
        clientSecret: 'pi_123_secret_abc',
        redirectUrl: null,
      }).success,
    ).toBe(true);
    expect(
      clientActionSchema.safeParse({
        type: 'REDIRECT',
        providerOrderId: 'fake_pi_1',
        publicKey: null,
        clientSecret: null,
        redirectUrl: 'https://example.test/pay',
      }).success,
    ).toBe(true);
    expect(
      clientActionSchema.safeParse({
        type: 'REDIRECT',
        providerOrderId: 'x',
        publicKey: null,
        clientSecret: null,
        redirectUrl: null,
      }).success,
    ).toBe(false);
  });

  it('validates the payment intent response', () => {
    const response = {
      paymentId: ID,
      provider: 'STRIPE',
      status: 'CREATED',
      clientAction: {
        type: 'SDK_CHECKOUT',
        providerOrderId: 'pi_123',
        publicKey: 'pk_test_123',
        clientSecret: 'pi_123_secret_abc',
        redirectUrl: null,
      },
      amount: inr(190850),
    };
    expect(paymentIntentResponseSchema.parse(response)).toEqual(response);
    expect(paymentIntentResponseSchema.safeParse({ ...response, provider: 'PAYPAL' }).success).toBe(
      false,
    );
  });
});

describe('tickets', () => {
  it('validates the ticket list', () => {
    const list = {
      bookingId: ID,
      bookingRef: 'TB7K3M9Q',
      tickets: [
        {
          ticketId: ID,
          seatLabel: 'G9',
          category: 'Premium',
          status: 'VALID',
          qr: 'v1.abc.def',
          qrSvgUrl: `/api/v1/tickets/${ID}/qr.svg`,
        },
      ],
    };
    expect(ticketListResponseSchema.parse(list)).toEqual(list);
    const tampered = { ...list, tickets: [{ ...list.tickets[0], qr: 'v2.abc.def' }] };
    expect(ticketListResponseSchema.safeParse(tampered).success).toBe(false);
  });

  it('caps the scanned token length and requires a show and device', () => {
    expect(
      ticketVerifyRequestSchema.safeParse({ qr: 'v1.a.b', showId: ID, deviceId: 'gate-2' }).success,
    ).toBe(true);
    expect(
      ticketVerifyRequestSchema.safeParse({ qr: 'x'.repeat(513), showId: ID, deviceId: 'g' })
        .success,
    ).toBe(false);
    expect(ticketVerifyRequestSchema.safeParse({ qr: 'v1.a.b', showId: ID }).success).toBe(false);
  });

  it('validates every scan result', () => {
    for (const result of ['ACCEPTED', 'ALREADY_USED', 'VOID', 'WRONG_SHOW', 'BAD_SIGNATURE']) {
      expect(
        ticketVerifyResponseSchema.safeParse({
          result,
          seatLabel: null,
          bookingRef: null,
          scannedAt: '2026-12-20T14:00:00Z',
          firstScannedAt: null,
        }).success,
      ).toBe(true);
    }
    expect(
      ticketVerifyResponseSchema.safeParse({
        result: 'MAYBE',
        seatLabel: null,
        bookingRef: null,
        scannedAt: '2026-12-20T14:00:00Z',
        firstScannedAt: null,
      }).success,
    ).toBe(false);
  });
});

describe('booking history', () => {
  it('accepts a page of bookings and bounds the page size', () => {
    const page = {
      items: [
        {
          bookingId: ID,
          bookingRef: 'TB7K3M9Q',
          status: 'PENDING_PAYMENT',
          show: {
            id: ID,
            startsAt: '2026-12-20T14:30:00Z',
            eventTitle: 'The Long Night',
            posterUrl: null,
            venueName: 'Galaxy',
            hallName: 'Audi 3',
            timezone: 'Asia/Kolkata',
          },
          seatLabels: ['G9', 'G10'],
          total: inr(70000),
          paymentDeadline: '2026-12-20T13:09:11Z',
          createdAt: '2026-12-20T13:02:11Z',
        },
      ],
      nextCursor: null,
    };
    expect(myBookingsResponseSchema.parse(page)).toEqual(page);
    expect(myBookingsQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(myBookingsQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(myBookingsQuerySchema.parse({ limit: '5', cursor: 'abc' })).toEqual({
      limit: 5,
      cursor: 'abc',
    });
  });
});

describe('FAKE provider page', () => {
  it('accepts only the two outcomes the page offers', () => {
    expect(fakePaymentCompleteRequestSchema.parse({ outcome: 'SUCCEED' })).toEqual({
      outcome: 'SUCCEED',
    });
    expect(fakePaymentCompleteRequestSchema.safeParse({ outcome: 'DELAY' }).success).toBe(false);
  });
});
