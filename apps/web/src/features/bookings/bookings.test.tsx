import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../auth/session';
import {
  BOOKING_ID,
  bookingDetail,
  confirmedBooking,
  inr,
  listItem,
  TICKET_IDS,
  ticketList,
} from '../../test/checkout-fixtures';
import { formatDateTime } from '../../lib/format';
import { PUNE, USER } from '../../test/fixtures';
import { mockApi, renderRoute } from '../../test/render';

type Routes = Parameters<typeof mockApi>[0];

function setup(path: string, extra: Routes = {}) {
  applyAuthResponse({ user: USER, accessToken: 'access-token', expiresIn: 900 });
  const requests = mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/bookings/${BOOKING_ID}`]: { body: confirmedBooking() },
    [`GET /api/v1/bookings/${BOOKING_ID}/tickets`]: { body: ticketList() },
    [`GET /api/v1/tickets/${TICKET_IDS[0]}/qr.svg`]: { body: '<svg/>' },
    [`GET /api/v1/tickets/${TICKET_IDS[1]}/qr.svg`]: { body: '<svg/>' },
    ...extra,
  });
  const view = renderRoute(path);
  return { requests, router: view.router };
}

describe('confirmation page', () => {
  it('shows the booking with a QR code per ticket, fetched with the access token', async () => {
    const { requests } = setup(`/bookings/${BOOKING_ID}`);
    expect(await screen.findByText("You're booked!")).toBeTruthy();
    // The reference is in the page header and again on every ticket stub.
    expect(screen.getAllByText('TB7K3M9Q').length).toBeGreaterThanOrEqual(1);
    const qr = await screen.findByAltText('Entry QR code for seat B4');
    expect(qr.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(await screen.findByAltText('Entry QR code for seat B5')).toBeTruthy();
    const qrRequest = requests.find((r) => r.path.endsWith('/qr.svg'))!;
    expect(qrRequest.headers.Authorization).toBe('Bearer access-token');
  });

  it('renders each ticket as a stub with seat, row, show time and booking reference', async () => {
    setup(`/bookings/${BOOKING_ID}`);
    const stub = await screen.findByRole('listitem', { name: 'Ticket for seat B4' });
    const field = (term: string) =>
      within(stub).getByText(term, { selector: 'dt' }).nextElementSibling!.textContent;
    expect(field('Seat')).toBe('B4');
    expect(field('Row')).toBe('B');
    expect(field('Booking ref')).toBe('TB7K3M9Q');
    expect(field('Show')).toMatch(/\d{1,2}:\d{2} [ap]m$/);
    expect(within(stub).getByText('Valid')).toBeTruthy();
    expect(await within(stub).findByAltText('Entry QR code for seat B4')).toBeTruthy();
    expect(screen.getAllByRole('listitem', { name: /^Ticket for seat / })).toHaveLength(2);
  });

  it('cancels a confirmed booking after confirming, showing the refund', async () => {
    let cancelled = false;
    const { requests } = setup(`/bookings/${BOOKING_ID}`, {
      [`GET /api/v1/bookings/${BOOKING_ID}`]: () => ({
        body: cancelled
          ? confirmedBooking({
              status: 'REFUND_PENDING',
              cancellation: {
                allowed: false,
                blockedReason: 'NOT_CANCELLABLE',
                deadline: null,
                refund: null,
              },
            })
          : confirmedBooking(),
      }),
      [`POST /api/v1/bookings/${BOOKING_ID}/cancel`]: () => {
        cancelled = true;
        return { status: 202, body: { status: 'REFUND_PENDING', refund: inr(88500) } };
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel booking' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Cancel this booking?' });
    expect(within(dialog).getByText(/₹885.00 will be refunded/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, cancel' }));
    expect(await screen.findByText(/Your money is on its way back/)).toBeTruthy();
    expect(requests.filter((r) => r.path.endsWith('/cancel'))).toHaveLength(1);
  });

  it('says when the cancellation window has closed', async () => {
    setup(`/bookings/${BOOKING_ID}`, {
      [`GET /api/v1/bookings/${BOOKING_ID}`]: {
        body: confirmedBooking({
          cancellation: {
            allowed: false,
            blockedReason: 'WINDOW_CLOSED',
            deadline: '2026-12-20T16:00:00Z',
            refund: null,
          },
        }),
      },
    });
    const closedAt = formatDateTime('2026-12-20T16:00:00Z', 'Asia/Kolkata');
    expect(closedAt).toMatch(/20 Dec, 9:30 pm$/);
    expect(await screen.findByText(`Cancellation closed at ${closedAt}.`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull();
  });

  it('links an unpaid booking to the payment step', async () => {
    setup(`/bookings/${BOOKING_ID}`, {
      [`GET /api/v1/bookings/${BOOKING_ID}`]: { body: bookingDetail() },
    });
    expect(
      (await screen.findByRole('link', { name: 'Continue to payment' })).getAttribute('href'),
    ).toBe(`/bookings/${BOOKING_ID}/pay`);
  });
});

describe('My bookings', () => {
  it('lists bookings, links pending ones to payment, and loads more', async () => {
    const pending = listItem(1, { status: 'PENDING_PAYMENT' });
    const { requests } = setup('/bookings', {
      'GET /api/v1/me/bookings': (req) => ({
        body: req.search.get('cursor')
          ? { items: [listItem(3)], nextCursor: null }
          : { items: [pending, listItem(2)], nextCursor: 'next-page' },
      }),
    });
    const list = await screen.findByRole('list', { name: 'Your bookings' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('Awaiting payment')).toBeTruthy();
    expect(within(list).getAllByRole('link')[0]!.getAttribute('href')).toBe(
      `/bookings/${pending.bookingId}/pay`,
    );
    // Show times are in the theatre's time zone: 18:00 UTC is 11:30 pm in India.
    expect(
      within(list).getAllByText(formatDateTime('2026-12-20T18:00:00Z', 'Asia/Kolkata')),
    ).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3));
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(
      requests
        .filter((r) => r.path === '/api/v1/me/bookings')
        .at(-1)!
        .search.get('cursor'),
    ).toBe('next-page');
  });

  it('invites a customer without bookings to browse movies', async () => {
    setup('/bookings', { 'GET /api/v1/me/bookings': { body: { items: [], nextCursor: null } } });
    expect(await screen.findByText('No bookings yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Browse movies' })).toBeTruthy();
  });

  it('is linked from the header when signed in', async () => {
    setup('/bookings', { 'GET /api/v1/me/bookings': { body: { items: [], nextCursor: null } } });
    const header = await screen.findByRole('banner');
    expect(within(header).getByRole('link', { name: 'My bookings' }).getAttribute('href')).toBe(
      '/bookings',
    );
  });
});
