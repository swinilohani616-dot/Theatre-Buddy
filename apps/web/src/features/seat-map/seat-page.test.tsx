import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Recommendation } from '@theatre-buddy/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { MOVIE, PUNE, SHOW, SHOW_ID, VENUE } from '../../test/fixtures';
import { makeLayout, makeSeatMap, PRICES } from '../../test/layout-fixture';
import { mockApi, renderRoute } from '../../test/render';

/** The seat layout page of the redesign (docs/13 §3.5): count sheet, stage, pay bar. */

const layout = makeLayout();
const show = { ...SHOW, layoutId: layout.id, prices: PRICES };
const LATER_ID = '0190f0a0-0000-7000-8000-0000000s0002';

function setup(extra: Parameters<typeof mockApi>[0] = {}) {
  const requests = mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/shows/${SHOW_ID}`]: { body: show },
    [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
    [`GET /api/v1/shows/${SHOW_ID}/seat-map`]: { body: makeSeatMap(layout, { B6: 'B' }) },
    ...extra,
  });
  const view = renderRoute(`/shows/${SHOW_ID}`);
  return { requests, router: view.router };
}

const seat = (label: string) => document.querySelector<SVGGElement>(`[data-seat="${label}"]`)!;
const sheet = () => screen.getByRole('dialog', { name: 'How many seats?' });
const payBar = () => screen.queryByRole('region', { name: 'Your booking' });

describe('“How many seats?” sheet', () => {
  it('asks first, remembers the answer for the session and limits the selection', async () => {
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    const dialog = sheet();
    expect(within(dialog).getByRole('radio', { name: '2' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.click(within(dialog).getByRole('radio', { name: '3' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select 3 seats' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sessionStorage.getItem('tb:seat-count')).toBe('3');
    expect(screen.getByRole('button', { name: 'Number of seats: 3. Change' })).toBeTruthy();

    for (const label of ['B1', 'B2', 'B3', 'B4']) fireEvent.click(seat(label));
    expect(seat('B4').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('status').textContent).toBe(
      'You asked for 3 seats. Change the number of seats to pick more.',
    );
  });

  it('is not asked again in the same tab, and can be changed from the seat page', async () => {
    sessionStorage.setItem('tb:seat-count', '4');
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Number of seats: 4. Change' }));
    expect(within(sheet()).getByRole('radio', { name: '4' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    // Arrow keys move through the numbers; Escape closes without changing anything.
    fireEvent.keyDown(within(sheet()).getByRole('radio', { name: '4' }), { key: 'ArrowRight' });
    expect(within(sheet()).getByRole('radio', { name: '5' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.keyDown(sheet(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sessionStorage.getItem('tb:seat-count')).toBe('4');
  });

  it('“Find the best N seats together” runs the group finder for that many people', async () => {
    const rec: Recommendation = {
      rank: 1,
      score: 0.9,
      kind: 'CONTIGUOUS',
      seatIds: ['seat-C4', 'seat-C5', 'seat-C6', 'seat-C7'],
      labels: ['C4', 'C5', 'C6', 'C7'],
      blocks: [{ rowLabel: 'C', fromLabel: 'C4', toLabel: 'C7' }],
      total: { amountMinor: 140000, currency: 'INR' },
      reasons: ['Side by side'],
    };
    const { requests } = setup({
      [`POST /api/v1/shows/${SHOW_ID}/group-recommendations`]: {
        body: { availabilityVersion: 1, fallbackUsed: false, recommendations: [rec] },
      },
    });
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(within(sheet()).getByRole('radio', { name: '4' }));
    fireEvent.click(
      within(sheet()).getByRole('button', { name: 'Find the best 4 seats together' }),
    );
    const list = await screen.findByRole('list', { name: 'Suggested seats' });
    expect(within(list).getByText('C4–C7')).toBeTruthy();
    const call = requests.find((r) => r.method === 'POST')!;
    expect(call.body).toMatchObject({ groupSize: 4 });
  });
});

describe('pay bar', () => {
  it('appears once seats are chosen, with the seats and “Pay ₹…”', async () => {
    sessionStorage.setItem('tb:seat-count', '3');
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    expect(payBar()).toBeNull();

    fireEvent.click(seat('B4'));
    fireEvent.click(seat('B5'));
    const bar = payBar()!;
    expect(within(bar).getByText('B4–B5')).toBeTruthy();
    expect(bar.textContent).toContain('2 seats · B4–B5');
    expect(within(bar).getByText('Pick 1 more seat for your group of 3.')).toBeTruthy();
    expect(within(bar).getByRole('button', { name: 'Pay ₹700.00' })).toBeTruthy();

    fireEvent.click(seat('B4'));
    fireEvent.click(seat('B5'));
    expect(payBar()).toBeNull();
  });
});

describe('3D view from the map', () => {
  const originalMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  /** Every media query reports not matching: a screen narrower than any breakpoint. */
  function narrowScreen() {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
  }

  it('opens for a seat chosen with the pointer, on a narrow screen too', async () => {
    narrowScreen();
    sessionStorage.setItem('tb:seat-count', '2');
    const { router } = setup();
    await screen.findByRole('group', { name: /Seat map/ });

    fireEvent.pointerDown(seat('B4'));
    fireEvent.click(seat('B4'));

    await waitFor(() => expect(router.state.location.search).toBe('?view=B4'));
    expect(await screen.findByRole('heading', { name: 'View from B4' })).toBeTruthy();
  });

  it('does not open for a seat chosen with the keyboard', async () => {
    sessionStorage.setItem('tb:seat-count', '2');
    const { router } = setup();
    await screen.findByRole('group', { name: /Seat map/ });

    fireEvent.keyDown(seat('B4'), { key: 'Enter' });
    expect(seat('B4').getAttribute('aria-pressed')).toBe('true');
    expect(router.state.location.search).toBe('');
  });
});

describe('the stage', () => {
  it('groups seats under price-class headings, with the screen at the bottom', async () => {
    sessionStorage.setItem('tb:seat-count', '2');
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    const headings = [...document.querySelectorAll('[data-price-heading]')].map((el) =>
      el.getAttribute('data-price-heading'),
    );
    expect(headings).toEqual(['₹200 Regular', '₹350 Premium · ₹200 Regular']);
    expect(screen.getByText('All eyes this way')).toBeTruthy();
    // Row A (nearest the screen) is drawn below row C: larger y in the drawing.
    const y = (label: string) =>
      Number(/translate\([^ ]+ ([^)]+)\)/.exec(seat(label).getAttribute('transform')!)![1]);
    expect(y('A2')).toBeGreaterThan(y('C2'));
  });

  it('offers the film’s other show times at this cinema that day', async () => {
    sessionStorage.setItem('tb:seat-count', '2');
    const slot = (id: string, startsAt: string) => ({
      id,
      startsAt,
      endsAt: startsAt,
      format: '2D',
      status: 'ON_SALE',
      hall: { id: 'h1', name: 'Audi 1' },
      priceFrom: null,
      seatsAvailable: 30,
      seatsTotal: 32,
    });
    setup({
      [`GET /api/v1/venues/${VENUE.slug}/shows`]: {
        body: {
          date: '2026-12-20',
          events: [
            {
              event: MOVIE,
              shows: [slot(LATER_ID, '2099-12-20T19:30:00Z'), slot(SHOW_ID, SHOW.startsAt)],
            },
          ],
        },
      },
    });
    const strip = await screen.findByRole('navigation', { name: 'Show times' });
    const current = within(strip).getByText('11:30 pm').closest('[aria-current]');
    expect(current?.getAttribute('aria-current')).toBe('page');
    const other = within(strip).getAllByRole('link');
    expect(other).toHaveLength(1);
    expect(other[0]!.getAttribute('href')).toBe(`/shows/${LATER_ID}`);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toBeTruthy());
  });
});
