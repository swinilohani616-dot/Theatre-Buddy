import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../auth/session';
import {
  BOOKING_ID,
  bookingDetail,
  confirmedBooking,
  fakeIntent,
  PAYMENT_ID,
  paymentStatus,
  ticketList,
} from '../../test/checkout-fixtures';
import { PUNE, SHOW_ID, USER } from '../../test/fixtures';
import { mockApi, problem, renderRoute } from '../../test/render';
import { pendingOutcome } from './pending';

type Routes = Parameters<typeof mockApi>[0];

function setup(path: string, extra: Routes = {}) {
  applyAuthResponse({ user: USER, accessToken: 'access-token', expiresIn: 900 });
  const requests = mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/bookings/${BOOKING_ID}`]: { body: bookingDetail() },
    [`POST /api/v1/bookings/${BOOKING_ID}/payments`]: { status: 201, body: fakeIntent() },
    [`POST /api/v1/payments/fake/${PAYMENT_ID}/complete`]: (req) => ({
      body: {
        paymentId: PAYMENT_ID,
        status: (req.body as { outcome: string }).outcome === 'SUCCEED' ? 'SUCCEEDED' : 'FAILED',
      },
    }),
    ...extra,
  });
  const view = renderRoute(path);
  return { requests, router: view.router };
}

describe('payment step (FAKE provider)', () => {
  it('creates the payment with a stable Idempotency-Key and pays successfully', async () => {
    const { requests, router } = setup(`/bookings/${BOOKING_ID}/pay`, {
      [`POST /api/v1/bookings/${BOOKING_ID}/payments/confirm-return`]: {
        body: paymentStatus(),
      },
      [`GET /api/v1/bookings/${BOOKING_ID}/payments/latest`]: { body: paymentStatus() },
    });
    expect(await screen.findByText(/Test payment \(development only\)/)).toBeTruthy();
    expect(screen.getByRole('timer').textContent).toMatch(/^[67]:\d{2}$/);
    const create = requests.find((r) => r.path === `/api/v1/bookings/${BOOKING_ID}/payments`)!;
    expect(create.headers['Idempotency-Key']).toBe(
      (JSON.parse(sessionStorage.getItem(`tb:payment-attempt:${BOOKING_ID}`)!) as { key: string })
        .key,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pay successfully' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}/pending`),
    );
    const complete = requests.find((r) => r.path.endsWith('/complete'))!;
    expect(complete.body).toEqual({ outcome: 'SUCCEED' });
  });

  it('can decline the card', async () => {
    const { requests } = setup(`/bookings/${BOOKING_ID}/pay`);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline the card' }));
    await waitFor(() =>
      expect(requests.find((r) => r.path.endsWith('/complete'))?.body).toEqual({
        outcome: 'DECLINE',
      }),
    );
  });

  it('explains when the time to pay has run out', async () => {
    setup(`/bookings/${BOOKING_ID}/pay`, {
      [`POST /api/v1/bookings/${BOOKING_ID}/payments`]: problem(409, 'HOLD_EXPIRED'),
    });
    expect(await screen.findByText('The time to pay has run out')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Choose seats again' }).getAttribute('href')).toBe(
      `/shows/${SHOW_ID}`,
    );
  });

  it('sends a confirmed booking to its tickets', async () => {
    const { router } = setup(`/bookings/${BOOKING_ID}/pay`, {
      [`GET /api/v1/bookings/${BOOKING_ID}`]: { body: confirmedBooking() },
      [`GET /api/v1/bookings/${BOOKING_ID}/tickets`]: { body: ticketList() },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}`));
  });
});

describe('pending payment', () => {
  it('checks with the provider once, polls, and opens the tickets when confirmed', async () => {
    let polls = 0;
    const { requests, router } = setup(`/bookings/${BOOKING_ID}/pending`, {
      [`POST /api/v1/bookings/${BOOKING_ID}/payments/confirm-return`]: {
        body: paymentStatus(),
      },
      [`GET /api/v1/bookings/${BOOKING_ID}/payments/latest`]: () => {
        polls += 1;
        return {
          body:
            polls < 2
              ? paymentStatus()
              : paymentStatus({ status: 'SUCCEEDED', bookingStatus: 'CONFIRMED' }),
        };
      },
      [`GET /api/v1/bookings/${BOOKING_ID}`]: { body: confirmedBooking() },
      [`GET /api/v1/bookings/${BOOKING_ID}/tickets`]: { body: ticketList() },
    });
    expect(await screen.findByText(/Confirming your payment of ₹885.00/)).toBeTruthy();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}`), {
      timeout: 5000,
    });
    expect(requests.filter((r) => r.path.endsWith('/confirm-return'))).toHaveLength(1);
    expect(await screen.findByText("You're booked!")).toBeTruthy();
  });

  it('offers to try again or release the seats after a failed payment', async () => {
    const failed = paymentStatus({ status: 'FAILED', failureMessage: 'Your card was declined.' });
    const { requests, router } = setup(`/bookings/${BOOKING_ID}/pending`, {
      [`POST /api/v1/bookings/${BOOKING_ID}/payments/confirm-return`]: { body: failed },
      [`GET /api/v1/bookings/${BOOKING_ID}/payments/latest`]: { body: failed },
      [`POST /api/v1/bookings/${BOOKING_ID}/cancel`]: {
        body: { status: 'CANCELLED', refund: null },
      },
    });
    expect(await screen.findByText("Your payment didn't go through")).toBeTruthy();
    expect(screen.getByText(/Your card was declined\./)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Release seats' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}`));
    const cancel = requests.find((r) => r.path.endsWith('/cancel'))!;
    expect(cancel.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('starts a new attempt on "Try again"', async () => {
    sessionStorage.setItem(
      `tb:payment-attempt:${BOOKING_ID}`,
      JSON.stringify({ key: 'old-attempt-key', fingerprint: 'pay' }),
    );
    const failed = paymentStatus({ status: 'FAILED' });
    const { router } = setup(`/bookings/${BOOKING_ID}/pending`, {
      [`POST /api/v1/bookings/${BOOKING_ID}/payments/confirm-return`]: { body: failed },
      [`GET /api/v1/bookings/${BOOKING_ID}/payments/latest`]: { body: failed },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/bookings/${BOOKING_ID}/pay`));
    await screen.findByText(/Test payment/);
    expect(sessionStorage.getItem(`tb:payment-attempt:${BOOKING_ID}`)).not.toContain(
      'old-attempt-key',
    );
  });

  it('explains a late payment that is being refunded', async () => {
    const late = paymentStatus({ status: 'SUCCEEDED', bookingStatus: 'REFUND_PENDING' });
    setup(`/bookings/${BOOKING_ID}/pending`, {
      [`POST /api/v1/bookings/${BOOKING_ID}/payments/confirm-return`]: { body: late },
      [`GET /api/v1/bookings/${BOOKING_ID}/payments/latest`]: { body: late },
    });
    expect(await screen.findByText(/arrived too late, so it is being refunded/)).toBeTruthy();
  });
});

describe('pendingOutcome', () => {
  it('maps payment and booking states to what the page shows', () => {
    expect(pendingOutcome(paymentStatus())).toBe('waiting');
    expect(pendingOutcome(paymentStatus({ status: 'CREATED' }))).toBe('waiting');
    expect(pendingOutcome(paymentStatus({ status: 'FAILED' }))).toBe('failed');
    expect(pendingOutcome(paymentStatus({ status: 'CANCELLED' }))).toBe('failed');
    expect(pendingOutcome(paymentStatus({ bookingStatus: 'CONFIRMED' }))).toBe('confirmed');
    expect(pendingOutcome(paymentStatus({ bookingStatus: 'EXPIRED' }))).toBe('expired');
    expect(pendingOutcome(paymentStatus({ bookingStatus: 'REFUNDED' }))).toBe('refunded');
    expect(pendingOutcome(paymentStatus({ bookingStatus: 'CANCELLED' }))).toBe('cancelled');
  });
});
