import type {
  BookingDetail,
  BookingListItem,
  Hold,
  PaymentIntentResponse,
  PaymentStatusResponse,
  QuoteResponse,
} from '@theatre-buddy/contracts';
import { SHOW_ID } from './fixtures';

/** Test data for the checkout, payment and booking pages (docs/04 §8–§10). */

export const HOLD_ID = '0190f0a0-0000-7000-8000-0000000c0001';
export const BOOKING_ID = '0190f0a0-0000-7000-8000-0000000b0001';
export const PAYMENT_ID = '0190f0a0-0000-7000-8000-0000000p0001';
export const TICKET_IDS = [
  '0190f0a0-0000-7000-8000-0000000t0001',
  '0190f0a0-0000-7000-8000-0000000t0002',
];

export const inr = (amountMinor: number) => ({ amountMinor, currency: 'INR' });

export function activeHold(over: Partial<Hold> = {}): Hold {
  const now = Date.now();
  return {
    holdId: HOLD_ID,
    status: 'ACTIVE',
    showId: SHOW_ID,
    seatIds: ['seat-B4', 'seat-B5'],
    expiresAt: new Date(now + 6 * 60_000).toISOString(),
    serverTime: new Date(now).toISOString(),
    availabilityVersion: 3,
    extensionsRemaining: 1,
    ...over,
  };
}

/** Two seats at ₹350 with a ₹50 fee and 18 % tax on (subtotal − discount + fee). */
export function quote(over: Partial<QuoteResponse> = {}): QuoteResponse {
  return {
    lines: [
      { seatId: 'seat-B4', label: 'B4', category: 'Regular', price: inr(35000) },
      { seatId: 'seat-B5', label: 'B5', category: 'Regular', price: inr(35000) },
    ],
    subtotal: inr(70000),
    discount: inr(0),
    fees: inr(5000),
    tax: inr(13500),
    total: inr(88500),
    coupon: null,
    ...over,
  };
}

export function bookingDetail(over: Partial<BookingDetail> = {}): BookingDetail {
  const now = Date.now();
  return {
    bookingId: BOOKING_ID,
    bookingRef: 'TB7K3M9Q',
    status: 'PENDING_PAYMENT',
    show: {
      id: SHOW_ID,
      startsAt: '2026-12-20T18:00:00Z',
      eventTitle: 'The Midnight Projector',
      venueName: 'Galaxy Central',
      hallName: 'Audi 1',
      timezone: 'Asia/Kolkata',
    },
    seats: [
      { label: 'B4', category: 'Regular', price: inr(35000) },
      { label: 'B5', category: 'Regular', price: inr(35000) },
    ],
    subtotal: inr(70000),
    discount: inr(0),
    fees: inr(5000),
    tax: inr(13500),
    total: inr(88500),
    paymentDeadline: new Date(now + 7 * 60_000).toISOString(),
    payment: null,
    tickets: [],
    createdAt: new Date(now).toISOString(),
    coupon: null,
    cancellation: { allowed: true, blockedReason: null, deadline: null, refund: null },
    ...over,
  };
}

export const confirmedBooking = (over: Partial<BookingDetail> = {}) =>
  bookingDetail({
    status: 'CONFIRMED',
    paymentDeadline: null,
    payment: { status: 'SUCCEEDED', provider: 'FAKE' },
    tickets: [
      { ticketId: TICKET_IDS[0]!, seatLabel: 'B4', status: 'VALID' },
      { ticketId: TICKET_IDS[1]!, seatLabel: 'B5', status: 'VALID' },
    ],
    cancellation: {
      allowed: true,
      blockedReason: null,
      deadline: '2026-12-20T16:00:00Z',
      refund: inr(88500),
    },
    ...over,
  });

export const fakeIntent = (): PaymentIntentResponse => ({
  paymentId: PAYMENT_ID,
  provider: 'FAKE',
  status: 'CREATED',
  clientAction: {
    type: 'SDK_CHECKOUT',
    providerOrderId: 'fake_pi_1',
    publicKey: 'pk_fake_theatre_buddy',
    clientSecret: 'fake_pi_1_secret',
    redirectUrl: null,
  },
  amount: inr(88500),
});

export const paymentStatus = (
  over: Partial<PaymentStatusResponse> = {},
): PaymentStatusResponse => ({
  paymentId: PAYMENT_ID,
  provider: 'FAKE',
  status: 'PROCESSING',
  amount: inr(88500),
  bookingStatus: 'PENDING_PAYMENT',
  failureMessage: null,
  ...over,
});

export const ticketList = () => ({
  bookingId: BOOKING_ID,
  bookingRef: 'TB7K3M9Q',
  tickets: [
    {
      ticketId: TICKET_IDS[0]!,
      seatLabel: 'B4',
      category: 'Regular',
      status: 'VALID' as const,
      qr: 'v1.payload.signature',
      qrSvgUrl: `/tickets/${TICKET_IDS[0]}/qr.svg`,
    },
    {
      ticketId: TICKET_IDS[1]!,
      seatLabel: 'B5',
      category: 'Regular',
      status: 'VALID' as const,
      qr: 'v1.payload.signature2',
      qrSvgUrl: `/tickets/${TICKET_IDS[1]}/qr.svg`,
    },
  ],
});

export function listItem(n: number, over: Partial<BookingListItem> = {}): BookingListItem {
  return {
    bookingId: `0190f0a0-0000-7000-8000-${String(n).padStart(12, '0')}`,
    bookingRef: `TB7K3M${String(n).padStart(2, '0')}`.replace(/[ILOU]/g, 'X'),
    status: 'CONFIRMED',
    show: {
      id: SHOW_ID,
      startsAt: '2026-12-20T18:00:00Z',
      eventTitle: `Movie ${n}`,
      posterUrl: null,
      venueName: 'Galaxy Central',
      hallName: 'Audi 1',
      timezone: 'Asia/Kolkata',
    },
    seatLabels: ['B4'],
    total: inr(44250),
    paymentDeadline: null,
    createdAt: '2026-12-03T10:00:00Z',
    ...over,
  };
}
