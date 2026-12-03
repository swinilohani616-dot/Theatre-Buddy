import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdminBookingDetail, AdminBookingListItem } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { page } from '../../../test/fixtures';
import { problem, renderRoute } from '../../../test/render';
import { mockAdminApi, SHOW_A, signInAs, VENUE_ID } from '../shows/admin-fixtures';

const BOOKING_ID = '0190f0a0-0000-7000-8000-0000000000d9';
const inr = (amountMinor: number) => ({ amountMinor, currency: 'INR' });

const ITEM: AdminBookingListItem = {
  id: BOOKING_ID,
  bookingRef: 'TB7K3M9Q',
  status: 'CONFIRMED',
  customerEmail: 'asha@example.com',
  customerName: 'Asha Rao',
  show: {
    id: SHOW_A,
    startsAt: '2026-12-20T13:00:00.000Z',
    status: 'ON_SALE',
    eventTitle: 'The Midnight Projector',
    venueId: VENUE_ID,
    venueName: 'PVR Nexus',
    hallName: 'Audi 1',
    timezone: 'Asia/Kolkata',
  },
  seatLabels: ['F7', 'F8'],
  total: inr(43540),
  createdAt: '2026-12-19T08:00:00.000Z',
};

const DETAIL: AdminBookingDetail = {
  ...ITEM,
  customer: { id: 'u1', email: 'asha@example.com', fullName: 'Asha Rao' },
  contactEmail: 'asha@example.com',
  subtotal: inr(40000),
  discount: inr(0),
  fees: inr(3540),
  tax: inr(0),
  couponCode: null,
  paymentDeadline: '2026-12-19T08:07:00.000Z',
  confirmedAt: '2026-12-19T08:01:00.000Z',
  seats: [
    { seatId: 's7', label: 'F7', category: 'Regular', price: inr(20000), status: 'ACTIVE' },
    { seatId: 's8', label: 'F8', category: 'Regular', price: inr(20000), status: 'ACTIVE' },
  ],
  payments: [
    {
      id: 'p1',
      provider: 'FAKE',
      providerPaymentId: 'fake_pi_1',
      amount: inr(43540),
      status: 'SUCCEEDED',
      failureMessage: null,
      createdAt: '2026-12-19T08:00:30.000Z',
      succeededAt: '2026-12-19T08:01:00.000Z',
    },
  ],
  refunds: [],
  tickets: [
    {
      id: 't1',
      ticketCode: 'K3M9QX',
      seatLabel: 'F7',
      status: 'USED',
      issuedAt: '2026-12-19T08:01:00.000Z',
      usedAt: '2026-12-20T12:40:00.000Z',
      voidedAt: null,
      scans: [{ result: 'ACCEPTED', scannedAt: '2026-12-20T12:40:00.000Z', deviceId: 'gate-2' }],
    },
  ],
  timeline: [
    {
      at: '2026-12-19T08:00:00.000Z',
      kind: 'BOOKING',
      title: 'Booking created',
      detail: null,
      actorEmail: null,
    },
    {
      at: '2026-12-19T08:01:00.000Z',
      kind: 'PAYMENT',
      title: 'Payment succeeded',
      detail: '₹435.40',
      actorEmail: null,
    },
  ],
  refundable: { allowed: true, reason: null },
};

describe('admin bookings', () => {
  it('searches by reference and email through the URL', async () => {
    signInAs('PLATFORM_ADMIN');
    const requests = mockAdminApi({ 'GET /api/v1/admin/bookings': { body: page([ITEM]) } });
    const { router } = renderRoute('/admin/bookings');
    expect(await screen.findByText('TB7K3M9Q')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Booking reference'), { target: { value: 'bad!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/6 to 12 letters and digits/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Booking reference'), { target: { value: 'tb7k3m9q' } });
    fireEvent.change(screen.getByLabelText('Customer email'), { target: { value: 'asha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(router.state.location.search).toBe('?ref=tb7k3m9q&email=asha'));
    await waitFor(() =>
      expect(
        requests.some(
          (r) => r.path === '/api/v1/admin/bookings' && r.search.get('email') === 'asha',
        ),
      ).toBe(true),
    );
  });

  it('passes a show filter from the URL and shows an empty result', async () => {
    signInAs('STAFF');
    const requests = mockAdminApi({ 'GET /api/v1/admin/bookings': { body: page([]) } });
    renderRoute(`/admin/bookings?showId=${SHOW_A}`);
    expect(await screen.findByText('No bookings match')).toBeTruthy();
    expect(requests.find((r) => r.path === '/api/v1/admin/bookings')?.search.get('showId')).toBe(
      SHOW_A,
    );
  });

  it('shows a booking and refunds it once, with an Idempotency-Key', async () => {
    signInAs('PLATFORM_ADMIN');
    let refunded = false;
    let calls = 0;
    const requests = mockAdminApi({
      [`GET /api/v1/admin/bookings/${BOOKING_ID}`]: () => ({
        body: refunded
          ? {
              ...DETAIL,
              status: 'REFUND_PENDING',
              refundable: { allowed: false, reason: 'Already being refunded' },
            }
          : DETAIL,
      }),
      [`POST /api/v1/admin/bookings/${BOOKING_ID}/refund`]: () => {
        calls += 1;
        if (calls === 1) return problem(503, 'SERVICE_UNAVAILABLE', { detail: 'Busy, try again.' });
        refunded = true;
        return {
          status: 202,
          body: {
            bookingId: BOOKING_ID,
            status: 'REFUND_PENDING',
            refund: { id: 'r1', amount: inr(43540), status: 'PENDING' },
          },
        };
      },
    });
    renderRoute(`/admin/bookings/${BOOKING_ID}`);
    expect(await screen.findByRole('heading', { name: 'Booking TB7K3M9Q' })).toBeTruthy();
    expect(screen.getByText('Payment succeeded')).toBeTruthy();
    expect(screen.getByText(/Scan: accepted/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Refund booking' }));
    const dialog = screen.getByRole('dialog', { name: 'Refund booking TB7K3M9Q?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund ₹435.40' }));
    expect(await within(dialog).findByText(/at least 3 characters/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Customer was ill' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund ₹435.40' }));
    expect(await within(dialog).findByText('Busy, try again.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refund ₹435.40' }));

    expect(await screen.findByText('Refund started')).toBeTruthy();
    const posts = requests.filter((r) => r.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[0]!.body).toEqual({ reason: 'Customer was ill' });
    const key = posts[0]!.headers['Idempotency-Key'];
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[1]!.headers['Idempotency-Key']).toBe(key); // the retry reuses the key
    expect(await screen.findByText(/Already being refunded/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refund booking' })).toBeNull();
  });
});
