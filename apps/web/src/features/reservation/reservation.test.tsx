import type { Hold } from '@theatre-buddy/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../auth/session';
import { setLiveSocketFactory } from '../../realtime/live-socket';
import { FakeSocket } from '../../test/fake-socket';
import { PUNE, SHOW, SHOW_ID, USER } from '../../test/fixtures';
import { makeLayout, makeSeatMap, PRICES } from '../../test/layout-fixture';
import { mockApi, problem, renderRoute, type MockRequest } from '../../test/render';
import { formatCountdown } from './countdown';

const layout = makeLayout();
const show = { ...SHOW, layoutId: layout.id, prices: PRICES };
const HOLD_ID = '0190f0a0-0000-7000-8000-0000000h0001';

function hold(seatIds: string[], over: Partial<Hold> = {}): Hold {
  const now = Date.now();
  return {
    holdId: HOLD_ID,
    status: 'ACTIVE',
    showId: SHOW_ID,
    seatIds,
    expiresAt: new Date(now + 8 * 60_000).toISOString(),
    serverTime: new Date(now).toISOString(),
    availabilityVersion: 2,
    extensionsRemaining: 1,
    ...over,
  };
}

type Routes = Parameters<typeof mockApi>[0];

function setup(extra: Routes = {}, { signedIn = true } = {}) {
  if (signedIn) applyAuthResponse({ user: USER, accessToken: 'access-token', expiresIn: 900 });
  const requests = mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/shows/${SHOW_ID}`]: { body: show },
    [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
    [`GET /api/v1/shows/${SHOW_ID}/seat-map`]: { body: makeSeatMap(layout) },
    [`GET /api/v1/shows/${SHOW_ID}/my-hold`]: { body: { hold: null } },
    'POST /api/v1/auth/refresh': problem(401, 'REFRESH_INVALID'),
    ...extra,
  });
  const view = renderRoute(`/shows/${SHOW_ID}`);
  return { requests, router: view.router };
}

const seat = (label: string) => document.querySelector<SVGGElement>(`[data-seat="${label}"]`)!;
const panel = () => screen.getByRole('complementary', { name: 'Your selection' });
/** The fixed bottom bar: "Pay ₹…" for a selection, the countdown while reserved. */
const payBar = () => screen.getByRole('region', { name: 'Your booking' });
const PAY = /^Pay ₹/;
const holdRequests = (requests: MockRequest[]) =>
  requests.filter((r) => r.method === 'POST' && r.path === `/api/v1/shows/${SHOW_ID}/holds`);

async function selectAndReserve(labels: string[]) {
  await screen.findByRole('group', { name: /Seat map/ });
  for (const label of labels) fireEvent.click(seat(label));
  fireEvent.click(within(payBar()).getByRole('button', { name: PAY }));
}

describe('reserving seats', () => {
  it('sends a signed-out customer to sign in, keeping the selection', async () => {
    const { router } = setup({}, { signedIn: false });
    await selectAndReserve(['B4', 'B5']);
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toBe(`?next=${encodeURIComponent(`/shows/${SHOW_ID}`)}`);
    expect(JSON.parse(sessionStorage.getItem(`tb:pending-selection:${SHOW_ID}`)!)).toEqual([
      'seat-B4',
      'seat-B5',
    ]);
  });

  it('restores the kept selection after signing in', async () => {
    sessionStorage.setItem(
      `tb:pending-selection:${SHOW_ID}`,
      JSON.stringify(['seat-B4', 'seat-B5']),
    );
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    await waitFor(() => expect(seat('B4').getAttribute('aria-pressed')).toBe('true'));
    expect(seat('B5').getAttribute('aria-pressed')).toBe('true');
    expect(within(panel()).getByText('2 seats: B4–B5')).toBeTruthy();
  });

  it('reserves, then shows the countdown and the seats as yours', async () => {
    const { requests } = setup({
      [`POST /api/v1/shows/${SHOW_ID}/holds`]: (req) => ({
        status: 201,
        body: hold((req.body as { seatIds: string[] }).seatIds),
      }),
    });
    await selectAndReserve(['B4', 'B5']);
    expect(
      await within(payBar()).findByText(/^Seats reserved until \d{1,2}:\d{2} [ap]m$/),
    ).toBeTruthy();
    const timer = within(payBar()).getByRole('timer');
    expect(timer.textContent).toMatch(/^[78]:\d{2}$/);
    expect(within(payBar()).getByText('2 seats: B4–B5')).toBeTruthy();
    // Payment is the next step: the bar leads to the checkout summary for this hold.
    expect(
      within(payBar()).getByRole('link', { name: 'Continue to payment' }).getAttribute('href'),
    ).toBe(`/checkout/${HOLD_ID}`);
    expect(within(payBar()).queryByRole('button', { name: /^Pay/ })).toBeNull();
    expect(within(panel()).getByText('Your seats are reserved')).toBeTruthy();
    expect(seat('B4').getAttribute('aria-label')).toContain('reserved for you');
    expect(seat('B4').querySelector('[data-mine]')).toBeTruthy();

    const [request] = holdRequests(requests);
    expect(request!.body).toEqual({ seatIds: ['seat-B4', 'seat-B5'] });
    expect(request!.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(sessionStorage.getItem(`tb:hold-attempt:${SHOW_ID}`)).toBeNull();

    // While reserved, clicking the map explains how to change seats.
    fireEvent.click(seat('C2'));
    expect(screen.getByText(/Choose “Change seats”/)).toBeTruthy();
  });

  it('marks seats taken by someone else and keeps the rest of the selection', async () => {
    setup({
      [`POST /api/v1/shows/${SHOW_ID}/holds`]: problem(409, 'SEAT_UNAVAILABLE', {
        detail: 'B5 was just taken by another customer.',
        meta: { unavailableSeatIds: ['seat-B5'], availabilityVersion: 2 },
      }),
    });
    await selectAndReserve(['B4', 'B5']);
    expect(await screen.findByText('B5 was just taken')).toBeTruthy();
    expect(seat('B4').getAttribute('aria-pressed')).toBe('true');
    expect(seat('B5').getAttribute('aria-pressed')).toBe('false');
    expect(within(panel()).getByText('1 seat: B4')).toBeTruthy();
    expect(within(payBar()).getByRole('button', { name: 'Pay ₹350.00' })).toBeTruthy();
  });

  it('retries a lost request with the same Idempotency-Key', async () => {
    let calls = 0;
    const { requests } = setup({
      [`POST /api/v1/shows/${SHOW_ID}/holds`]: (req) => {
        calls += 1;
        if (calls === 1) throw new TypeError('Failed to fetch');
        return { status: 201, body: hold((req.body as { seatIds: string[] }).seatIds) };
      },
    });
    await selectAndReserve(['C4']);
    expect(
      await within(payBar()).findByText(/^Seats reserved until/, {}, { timeout: 4000 }),
    ).toBeTruthy();
    const attempts = holdRequests(requests);
    expect(attempts).toHaveLength(2);
    expect(attempts[1]!.headers['Idempotency-Key']).toBe(attempts[0]!.headers['Idempotency-Key']);
  });

  it('extends once, then offers no further extension', async () => {
    const first = hold(['seat-C5']);
    const extended = {
      ...first,
      expiresAt: new Date(Date.parse(first.expiresAt) + 120_000).toISOString(),
      serverTime: new Date().toISOString(),
      extensionsRemaining: 0,
    };
    const { requests } = setup({
      [`POST /api/v1/shows/${SHOW_ID}/holds`]: { status: 201, body: first },
      [`POST /api/v1/holds/${HOLD_ID}/extend`]: { body: extended },
    });
    await selectAndReserve(['C5']);
    const extend = await within(payBar()).findByRole('button', {
      name: 'Keep them 2 more minutes',
    });
    fireEvent.click(extend);
    await waitFor(() =>
      expect(
        within(payBar()).queryByRole('button', { name: 'Keep them 2 more minutes' }),
      ).toBeNull(),
    );
    expect(within(payBar()).getByRole('timer').textContent).toMatch(/^(9|10):\d{2}$/);
    expect(requests.some((r) => r.path === `/api/v1/holds/${HOLD_ID}/extend`)).toBe(true);
  });

  it('“Change seats” releases the hold and keeps the seats selected', async () => {
    const { requests } = setup({
      [`POST /api/v1/shows/${SHOW_ID}/holds`]: { status: 201, body: hold(['seat-C7', 'seat-C8']) },
      [`DELETE /api/v1/holds/${HOLD_ID}`]: { status: 204, body: null },
    });
    await selectAndReserve(['C7', 'C8']);
    fireEvent.click(await within(payBar()).findByRole('button', { name: 'Change seats' }));
    expect(await within(payBar()).findByRole('button', { name: PAY })).toBeTruthy();
    expect(seat('C7').getAttribute('aria-pressed')).toBe('true');
    expect(within(panel()).getByText('2 seats: C7–C8')).toBeTruthy();
    expect(requests.some((r) => r.method === 'DELETE')).toBe(true);
  });

  it('restores a live hold after a reload', async () => {
    setup({
      [`GET /api/v1/shows/${SHOW_ID}/my-hold`]: { body: { hold: hold(['seat-B9']) } },
    });
    const bar = await screen.findByRole('region', { name: 'Your booking' });
    expect(await within(bar).findByText(/^Seats reserved until/)).toBeTruthy();
    await waitFor(() =>
      expect(seat('B9').getAttribute('aria-label')).toContain('reserved for you'),
    );
  });

  it('points to My bookings when the seats are already in checkout', async () => {
    setup({
      [`GET /api/v1/shows/${SHOW_ID}/my-hold`]: {
        body: { hold: hold(['seat-B9'], { status: 'CHECKOUT', extensionsRemaining: 0 }) },
      },
    });
    const bar = await screen.findByRole('region', { name: 'Your booking' });
    expect(await within(bar).findByText('Your booking awaits payment')).toBeTruthy();
    expect(within(bar).getByRole('link', { name: 'Go to My bookings' }).getAttribute('href')).toBe(
      '/bookings',
    );
    expect(within(bar).queryByRole('button', { name: PAY })).toBeNull();
    expect(within(bar).queryByRole('link', { name: 'Continue to payment' })).toBeNull();
  });
});

describe('when the reservation expires', () => {
  it('ends on the server’s hold:expired event', async () => {
    const socket = new FakeSocket();
    socket.acks['show:subscribe'] = () => ({ ok: true, currentVersion: 1, resync: false });
    setLiveSocketFactory(() => socket);
    setup({ [`POST /api/v1/shows/${SHOW_ID}/holds`]: { status: 201, body: hold(['seat-B2']) } });
    act(() => socket.serverConnect());
    await selectAndReserve(['B2']);
    await within(payBar()).findByText(/^Seats reserved until/);
    await waitFor(() =>
      expect(socket.emitted).toContainEqual({
        event: 'hold:subscribe',
        payload: { holdId: HOLD_ID, token: 'access-token' },
      }),
    );
    act(() =>
      socket.serverEmit('hold:expiring', { holdId: HOLD_ID, expiresAt: 'x', secondsLeft: 60 }),
    );
    expect(await within(payBar()).findByText(/Less than a minute left/)).toBeTruthy();
    act(() => socket.serverEmit('hold:expired', { holdId: HOLD_ID, releasedSeatIds: ['seat-B2'] }));
    expect(await screen.findByText('Your reservation expired')).toBeTruthy();
    expect(within(panel()).getByText('No seats selected yet')).toBeTruthy();
  });

  it('ends when the countdown reaches zero', async () => {
    const now = Date.now();
    setup({
      [`POST /api/v1/shows/${SHOW_ID}/holds`]: {
        status: 201,
        body: hold(['seat-B3'], {
          expiresAt: new Date(now + 1_200).toISOString(),
          serverTime: new Date(now).toISOString(),
        }),
      },
    });
    await selectAndReserve(['B3']);
    await within(payBar()).findByText(/^Seats reserved until/);
    expect(await screen.findByText('Your reservation expired', {}, { timeout: 3000 })).toBeTruthy();
  });
});

describe('formatCountdown', () => {
  it('formats minutes and seconds', () => {
    expect(formatCountdown(480_000)).toBe('8:00');
    expect(formatCountdown(61_500)).toBe('1:02');
    expect(formatCountdown(0)).toBe('0:00');
  });
});
