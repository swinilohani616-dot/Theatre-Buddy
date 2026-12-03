import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Layout } from '@theatre-buddy/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUNE, SHOW, SHOW_ID, USER } from '../../test/fixtures';
import { makeLayout, makeSeatMap, PRICES } from '../../test/layout-fixture';
import { applyAuthResponse } from '../../auth/session';
import { mockApi, problem, renderRoute } from '../../test/render';
import { resetWebGLProbeForTests } from './quality/quality';

/**
 * The 3D viewer in jsdom, which has no WebGL: the viewer falls back to the sightline
 * diagrams, with the same metrics, controls and 2D sync as the 3D view.
 */

const layout = makeLayout();
const show = { ...SHOW, layoutId: layout.id, prices: PRICES };

function setup(path = `/shows/${SHOW_ID}`, layoutBody: Layout = layout) {
  mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/shows/${SHOW_ID}`]: { body: show },
    [`GET /api/v1/layouts/${layout.id}`]: { body: layoutBody },
    [`GET /api/v1/shows/${SHOW_ID}/seat-map`]: { body: makeSeatMap(layout, { B6: 'B' }) },
  });
  return renderRoute(path);
}

const seat = (label: string) => document.querySelector<SVGGElement>(`[data-seat="${label}"]`)!;
const viewer = () => screen.getByRole('region', { name: /^View from [A-Z]+[0-9]+$/ });
const metric = (key: string) =>
  viewer().querySelector<HTMLElement>(`[data-metric="${key}"] dd span`)!.textContent;
const panel = () => screen.getByRole('complementary', { name: 'Your selection' });
const layoutSeat = (label: string) => layout.seats.find((s) => s.label === label)!;

beforeEach(() => {
  resetWebGLProbeForTests();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

describe('3D seat view without WebGL', () => {
  it('opens from ?view= with the sightline diagrams and the seat metrics', async () => {
    setup(`/shows/${SHOW_ID}?view=B5`);
    expect(await screen.findByRole('heading', { name: 'View from B5' })).toBeTruthy();
    expect(within(viewer()).getByText(/can't show 3D graphics/)).toBeTruthy();
    expect(within(viewer()).getByRole('img', { name: /Side view of the hall/ })).toBeTruthy();
    expect(within(viewer()).getByRole('img', { name: /Plan of the hall/ })).toBeTruthy();

    const { viewMetrics, viewScore } = layoutSeat('B5');
    expect(metric('score')).toBe(`${viewScore} / 100`);
    expect(metric('distance')).toBe(`${viewMetrics.distanceM.toFixed(1)} m`);
    expect(metric('widths')).toBe(`${viewMetrics.distanceInScreenWidths.toFixed(2)} ×`);
    expect(metric('hva')).toBe(`${viewMetrics.horizontalViewingAngleDeg.toFixed(0)}°`);
    expect(metric('obstruction')).toBe(`${Math.round(viewMetrics.obstruction * 100)}%`);
    // Camera controls are hidden without a 3D view; seat stepping still works.
    expect(within(viewer()).queryByRole('button', { name: 'Reset camera' })).toBeNull();
    expect(within(viewer()).getByRole('button', { name: 'Next seat, B6' })).toBeTruthy();
  });

  it('opens from the 2D map for the seat last chosen, and back closes it', async () => {
    const { router } = setup();
    await screen.findByRole('group', { name: /Seat map/ });
    expect(within(panel()).getByText(/Choose a seat on the map/)).toBeTruthy();

    fireEvent.click(seat('B4'));
    fireEvent.click(within(panel()).getByRole('button', { name: 'View from B4' }));
    expect(await screen.findByRole('heading', { name: 'View from B4' })).toBeTruthy();
    expect(router.state.location.search).toBe('?view=B4');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'View from B4' }));

    await act(() => router.navigate(-1));
    expect(screen.queryByRole('region', { name: /^View from [A-Z]+[0-9]+$/ })).toBeNull();
    expect(router.state.location.search).toBe('');
  });

  it('steps to the previous and next seat in the row, updating the metrics', async () => {
    const { router } = setup(`/shows/${SHOW_ID}?view=B4`);
    await screen.findByRole('heading', { name: 'View from B4' });
    const before = metric('distance');

    fireEvent.click(within(viewer()).getByRole('button', { name: 'Previous seat, B3' }));
    expect(await screen.findByRole('heading', { name: 'View from B3' })).toBeTruthy();
    expect(router.state.location.search).toBe('?view=B3');
    // B3 is across the aisle, further off-centre: its numbers differ.
    expect(metric('offAxis')).toBe(`${layoutSeat('B3').viewMetrics.offAxisDeg.toFixed(0)}°`);
    expect(metric('distance')).toBe(`${layoutSeat('B3').viewMetrics.distanceM.toFixed(1)} m`);

    fireEvent.keyDown(viewer(), { key: 'ArrowRight' });
    expect(await screen.findByRole('heading', { name: 'View from B4' })).toBeTruthy();
    expect(metric('distance')).toBe(before);
    fireEvent.keyDown(viewer(), { key: 'ArrowRight' });
    expect(await screen.findByRole('heading', { name: 'View from B5' })).toBeTruthy();
    // Page Up / Page Down step too (inside the 3D view the arrows turn the camera instead).
    fireEvent.keyDown(viewer(), { key: 'PageUp' });
    expect(await screen.findByRole('heading', { name: 'View from B4' })).toBeTruthy();
    fireEvent.keyDown(viewer(), { key: 'PageDown' });
    expect(await screen.findByRole('heading', { name: 'View from B5' })).toBeTruthy();
  });

  it('closes back to the map, keeping the seat focused there', async () => {
    const { router } = setup(`/shows/${SHOW_ID}?view=C9`);
    await screen.findByRole('heading', { name: 'View from C9' });
    // The map follows the seat being viewed: it becomes the keyboard focus target.
    expect(seat('C9').getAttribute('tabindex')).toBe('0');
    fireEvent.click(within(viewer()).getByRole('button', { name: 'Back to the seat map' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: /^View from [A-Z]+[0-9]+$/ })).toBeNull(),
    );
    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('group', { name: /Seat map/ })).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'View from C9' })).toBeTruthy();
  });

  it('selects and deselects the viewed seat with the 2D selection rules', async () => {
    setup(`/shows/${SHOW_ID}?view=B5`);
    await screen.findByRole('heading', { name: 'View from B5' });
    fireEvent.click(within(viewer()).getByRole('button', { name: 'Select B5' }));
    expect(seat('B5').getAttribute('aria-pressed')).toBe('true');
    expect(within(panel()).getByText('1 seat: B5')).toBeTruthy();

    fireEvent.click(within(viewer()).getByRole('button', { name: 'Next seat, B6' }));
    await screen.findByRole('heading', { name: 'View from B6' });
    // B6 is booked: it can be viewed but not selected.
    expect(within(viewer()).getByText(/not available/)).toBeTruthy();
    expect(
      within(viewer()).getByRole<HTMLButtonElement>('button', { name: 'Select B6' }).disabled,
    ).toBe(true);

    fireEvent.click(within(viewer()).getByRole('button', { name: 'Previous seat, B5' }));
    await screen.findByRole('heading', { name: 'View from B5' });
    fireEvent.click(
      within(viewer()).getByRole('button', { name: 'Remove B5 from your selection' }),
    );
    expect(seat('B5').getAttribute('aria-pressed')).toBe('false');
    expect(within(panel()).getByText('No seats selected yet')).toBeTruthy();
  });

  it('says so when the seat in the link does not exist', async () => {
    setup(`/shows/${SHOW_ID}?view=Z99`);
    expect(await screen.findByText('There is no seat Z99 in this hall')).toBeTruthy();
    expect(screen.getByRole('group', { name: /Seat map/ })).toBeTruthy();
  });

  it('refuses to place a camera for a seat with invalid geometry', async () => {
    const broken: Layout = {
      ...layout,
      seats: layout.seats.map((s) =>
        s.label === 'B5' ? { ...s, position: { ...s.position, z: -3 } } : s,
      ),
    };
    setup(`/shows/${SHOW_ID}?view=B5`, broken);
    expect(await screen.findByText("Seat view isn't available for this seat")).toBeTruthy();
    expect(
      within(viewer()).getByText(/the seat's position in this hall's layout is invalid/),
    ).toBeTruthy();
    expect(within(viewer()).queryByRole('img', { name: /Side view/ })).toBeNull();
    expect(within(viewer()).queryByText('View score')).toBeNull();
  });
});

describe('3D seat view with a reservation (Phase 6)', () => {
  it('shows a seat you have reserved as yours, not as unavailable', async () => {
    applyAuthResponse({ user: USER, accessToken: 'access-token', expiresIn: 900 });
    const now = Date.now();
    mockApi({
      'GET /api/v1/cities': { body: [PUNE] },
      [`GET /api/v1/shows/${SHOW_ID}`]: { body: show },
      [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
      [`GET /api/v1/shows/${SHOW_ID}/seat-map`]: { body: makeSeatMap(layout, { B9: 'H' }) },
      [`GET /api/v1/shows/${SHOW_ID}/my-hold`]: {
        body: {
          hold: {
            holdId: '0190f0a0-0000-7000-8000-000000000h01',
            status: 'ACTIVE',
            showId: SHOW_ID,
            seatIds: ['seat-B9'],
            expiresAt: new Date(now + 8 * 60_000).toISOString(),
            serverTime: new Date(now).toISOString(),
            availabilityVersion: 1,
            extensionsRemaining: 1,
          },
        },
      },
      'POST /api/v1/auth/refresh': problem(401, 'REFRESH_INVALID'),
    });
    renderRoute(`/shows/${SHOW_ID}?view=B9`);
    await screen.findByRole('heading', { name: 'View from B9' });
    expect(await within(viewer()).findByText(/, reserved for you/)).toBeTruthy();
    expect(within(viewer()).queryByText(/not available/)).toBeNull();
    expect(within(viewer()).getByText('B9 is reserved for you.')).toBeTruthy();
    expect(within(viewer()).queryByRole('button', { name: 'Select B9' })).toBeNull();
  });
});
