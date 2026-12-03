import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../auth/session';
import { activeHold, BOOKING_ID, HOLD_ID, inr, quote } from '../../test/checkout-fixtures';
import { PUNE, SHOW, SHOW_ID, USER } from '../../test/fixtures';
import { mockApi, problem, renderRoute, type MockRequest } from '../../test/render';

type Routes = Parameters<typeof mockApi>[0];

function setup(extra: Routes = {}) {
  applyAuthResponse({ user: USER, accessToken: 'access-token', expiresIn: 900 });
  const requests = mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/holds/${HOLD_ID}`]: { body: activeHold() },
    [`GET /api/v1/shows/${SHOW_ID}`]: { body: SHOW },
    'POST /api/v1/bookings/quote': (req) => {
      const code = (req.body as { couponCode?: string }).couponCode;
      return {
        body: code ? quote({ coupon: { code, applied: false, reason: 'EXPIRED' } }) : quote(),
      };
    },
    ...extra,
  });
  const view = renderRoute(`/checkout/${HOLD_ID}`);
  return { requests, router: view.router };
}

const bookingPosts = (requests: MockRequest[]) =>
  requests.filter((r) => r.method === 'POST' && r.path === '/api/v1/bookings');

describe('checkout summary', () => {
  it('shows the seats, the server price breakdown and the countdown', async () => {
    setup();
    expect(await screen.findByRole('button', { name: 'Pay ₹885.00' })).toBeTruthy();
    expect(screen.getByText('B4')).toBeTruthy();
    const breakdown = screen.getByLabelText('Price breakdown');
    expect(breakdown.textContent).toContain('Convenience fee₹50.00');
    expect(breakdown.textContent).toContain('Taxes₹135.00');
    expect(screen.getByRole('timer').textContent).toMatch(/^[56]:\d{2}$/);
    expect(await screen.findByText(/The Midnight Projector/)).toBeTruthy();
  });

  it('validates the coupon format locally and explains a server rejection', async () => {
    const { requests } = setup();
    await screen.findByRole('button', { name: /^Pay/ });
    const input = screen.getByLabelText('Coupon code');

    fireEvent.change(input, { target: { value: 'a b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByText(/Codes are 3–32 letters/)).toBeTruthy();
    expect(requests.filter((r) => r.path === '/api/v1/bookings/quote')).toHaveLength(1);

    fireEvent.change(input, { target: { value: 'welcome10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('This code has expired.')).toBeTruthy();
    const quotes = requests.filter((r) => r.path === '/api/v1/bookings/quote');
    expect(quotes.at(-1)!.body).toEqual({ holdId: HOLD_ID, couponCode: 'WELCOME10' });
  });

  it('creates the booking with an Idempotency-Key and goes to the payment step', async () => {
    const { requests, router } = setup({
      'POST /api/v1/bookings': {
        status: 201,
        body: {
          bookingId: BOOKING_ID,
          bookingRef: 'TB7K3M9Q',
          status: 'PENDING_PAYMENT',
          total: inr(88500),
          paymentDeadline: new Date(Date.now() + 420_000).toISOString(),
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹885.00' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}/pay`));
    const [post] = bookingPosts(requests);
    expect(post!.body).toEqual({ holdId: HOLD_ID, quotedTotalMinor: 88500 });
    expect(post!.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('shows a changed price and books at the new total once confirmed', async () => {
    let calls = 0;
    const newQuote = quote({ fees: inr(6000), tax: inr(13680), total: inr(89680) });
    const { requests, router } = setup({
      'POST /api/v1/bookings': () => {
        calls += 1;
        return calls === 1
          ? problem(409, 'PRICE_CHANGED', { meta: { quote: newQuote } })
          : {
              status: 201,
              body: {
                bookingId: BOOKING_ID,
                bookingRef: 'TB7K3M9Q',
                status: 'PENDING_PAYMENT',
                total: inr(89680),
                paymentDeadline: new Date(Date.now() + 420_000).toISOString(),
              },
            };
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹885.00' }));
    expect(await screen.findByText('The price changed')).toBeTruthy();
    expect(screen.getByText(/It was ₹885.00/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₹896.80' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}/pay`));
    const posts = bookingPosts(requests);
    expect(posts.map((p) => (p.body as { quotedTotalMinor: number }).quotedTotalMinor)).toEqual([
      88500, 89680,
    ]);
    // A different total is a different attempt, with its own key.
    expect(posts[0]!.headers['Idempotency-Key']).not.toBe(posts[1]!.headers['Idempotency-Key']);
  });

  it('confirms a zero-total booking straight away', async () => {
    const free = quote({
      discount: inr(70000),
      fees: inr(0),
      tax: inr(0),
      total: inr(0),
      coupon: { code: 'FREESHOW', applied: true },
    });
    const { router } = setup({
      'POST /api/v1/bookings/quote': { body: free },
      'POST /api/v1/bookings': {
        status: 201,
        body: {
          bookingId: BOOKING_ID,
          bookingRef: 'TB7K3M9Q',
          status: 'CONFIRMED',
          total: inr(0),
          paymentDeadline: new Date().toISOString(),
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm booking' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}`));
  });

  it('sends the customer back to the show when the hold has expired', async () => {
    setup({ 'POST /api/v1/bookings': problem(409, 'HOLD_EXPIRED') });
    fireEvent.click(await screen.findByRole('button', { name: /^Pay/ }));
    expect(await screen.findByText('Your reservation has ended')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Choose seats again' }).getAttribute('href')).toBe(
      `/shows/${SHOW_ID}`,
    );
  });

  it('continues an existing booking for the same hold', async () => {
    const { router } = setup({
      'POST /api/v1/bookings': problem(409, 'INVALID_STATE_TRANSITION', {
        meta: { bookingId: BOOKING_ID },
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Pay/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}/pay`));
  });
});
