import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUNE, SHOW, SHOW_ID } from '../../test/fixtures';
import { makeLayout, makeSeatMap, PRICES } from '../../test/layout-fixture';
import { mockApi, renderRoute } from '../../test/render';
import type { AuditoriumCanvasProps } from './AuditoriumCanvas';

/**
 * The viewer with WebGL "available". jsdom can't run Three.js, so the lazily loaded canvas
 * is replaced by a stand-in that exposes the props the real one receives and lets the test
 * fire its callbacks (pick a seat, lose the context, finish a camera flight).
 */

const stub = vi.hoisted(() => ({ mounts: 0, crash: false, release: () => {} }));

vi.mock('./quality/quality', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./quality/quality')>()),
  probeWebGL: () => ({ supported: true, renderer: 'Test GPU' }),
}));

vi.mock('./loadCanvas', () => ({
  prefetchSeatView: () => {},
  loadAuditoriumCanvas: () =>
    new Promise((resolve) => {
      stub.release = () => resolve({ default: StubCanvas });
    }),
}));

function StubCanvas(props: AuditoriumCanvasProps) {
  if (stub.crash) throw new Error('WebGL context could not be created');
  useEffect(() => {
    stub.mounts += 1;
  }, []);
  const pick = (label: string) =>
    props.onPick(props.layout.seats.find((s) => s.label === label)!.id);
  return (
    <div
      data-testid="canvas"
      data-mode={props.mode}
      data-fit={String(props.fitScreen)}
      data-audience={String(props.showAudience)}
      data-reset={props.resetToken}
      data-pose={props.seatPose ? 'yes' : 'no'}
      data-dpr={props.quality.dpr.join(',')}
      data-poster={props.poster?.url ?? ''}
      data-title={props.poster?.title ?? ''}
      data-audience-seats={props.audienceSeatIds?.length ?? ''}
    >
      <button onClick={() => props.onReady()}>Draw first frame</button>
      <button onClick={() => pick('C9')}>Pick C9</button>
      <button onClick={() => props.onContextLost()}>Lose context</button>
      <button onClick={() => props.onTransition({ active: true, dim: true })}>Start flight</button>
      <button onClick={() => props.onTransition({ active: false, dim: false })}>Land</button>
    </div>
  );
}

const layout = makeLayout();
const show = { ...SHOW, layoutId: layout.id, prices: PRICES };

function setup(path: string) {
  mockApi({
    'GET /api/v1/cities': { body: [PUNE] },
    [`GET /api/v1/shows/${SHOW_ID}`]: { body: show },
    [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
    [`GET /api/v1/shows/${SHOW_ID}/seat-map`]: { body: makeSeatMap(layout) },
  });
  return renderRoute(path);
}

const viewer = () => screen.getByRole('region', { name: /^View from [A-Z]+[0-9]+$/ });
const canvas = () => screen.getByTestId('canvas');
const seat = (label: string) => document.querySelector<SVGGElement>(`[data-seat="${label}"]`)!;
const panel = () => screen.getByRole('complementary', { name: 'Your selection' });

async function openWithCanvas(path = `/shows/${SHOW_ID}?view=B5`) {
  const result = setup(path);
  await screen.findByRole('heading', { name: /^View from/ });
  await act(() => Promise.resolve(stub.release()));
  await screen.findByTestId('canvas');
  return result;
}

afterEach(() => {
  stub.crash = false;
  stub.mounts = 0;
});

describe('3D seat view with WebGL', () => {
  it('shows loading progress while the chunk loads and the scene builds', async () => {
    setup(`/shows/${SHOW_ID}?view=B5`);
    const loading = await screen.findByRole('progressbar', { name: 'Loading the 3D view' });
    expect(loading.getAttribute('aria-valuenow')).toBe('1');
    await act(() => Promise.resolve(stub.release()));
    const building = await screen.findByRole('progressbar', { name: 'Building the auditorium' });
    expect(building.getAttribute('aria-valuenow')).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Draw first frame' }));
    expect(screen.queryByRole('progressbar')).toBeNull();
    // Starts in seat view with a valid camera pose; the DPR is clamped.
    expect(canvas().dataset.mode).toBe('seat');
    expect(canvas().dataset.pose).toBe('yes');
    expect(canvas().dataset.dpr).toBe('1,2');
  });

  it('passes the camera controls to the scene', async () => {
    await openWithCanvas();
    const controls = within(viewer()).getByRole('toolbar', { name: '3D view controls' });
    fireEvent.click(within(controls).getByRole('button', { name: 'Fit screen' }));
    expect(canvas().dataset.fit).toBe('true');
    fireEvent.click(within(controls).getByRole('button', { name: 'Show audience' }));
    expect(canvas().dataset.audience).toBe('true');
    expect(
      within(controls).getByRole('button', { name: 'Show audience' }).getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(within(controls).getByRole('button', { name: 'Reset camera' }));
    expect(canvas().dataset.reset).toBe('1');

    fireEvent.click(within(controls).getByRole('button', { name: 'Overview' }));
    expect(canvas().dataset.mode).toBe('overview');
    expect(canvas().dataset.fit).toBe('false'); // fit screen only applies from a seat
    expect(
      within(controls).getByRole<HTMLButtonElement>('button', { name: 'Fit screen' }).disabled,
    ).toBe(true);
  });

  it('puts the film on the screen and fills taken seats with an audience', async () => {
    await openWithCanvas();
    // Without a posterUrl prop the viewer uses the show the page already loaded.
    expect(canvas().dataset.poster).toBe(SHOW.event.posterUrl);
    expect(canvas().dataset.title).toBe(SHOW.event.title);
    fireEvent.click(within(viewer()).getByRole('button', { name: 'Show audience' }));
    // Nobody has booked in this fixture: a full-house preview, said so in words.
    expect(
      within(viewer()).getByText(/nobody has booked yet, so every seat is filled/),
    ).toBeTruthy();
    expect(Number(canvas().dataset.audienceSeats)).toBe(layout.seats.length - 1);
  });

  it('picking a seat in 3D moves the view there and focuses it on the 2D map', async () => {
    const { router } = await openWithCanvas();
    fireEvent.click(screen.getByRole('button', { name: 'Pick C9' }));
    expect(await screen.findByRole('heading', { name: 'View from C9' })).toBeTruthy();
    expect(router.state.location.search).toBe('?view=C9');
    expect(seat('C9').getAttribute('tabindex')).toBe('0');
    expect(within(panel()).getByRole('button', { name: 'View from C9' })).toBeTruthy();
    const distance = layout.seats.find((s) => s.label === 'C9')!.viewMetrics.distanceM;
    expect(within(viewer()).getByText(`${distance.toFixed(1)} m`)).toBeTruthy();

    // Selecting from the viewer uses the 2D selection rules.
    fireEvent.click(within(viewer()).getByRole('button', { name: 'Select C9' }));
    expect(seat('C9').getAttribute('aria-pressed')).toBe('true');
    expect(within(panel()).getByText('1 seat: C9')).toBeTruthy();
  });

  it('dims the house lights while the camera flies to the seat', async () => {
    await openWithCanvas();
    const header = within(viewer())
      .getByRole('heading', { name: 'View from B5' })
      .closest('header')!;
    expect(header.className).toContain('opacity-100');
    fireEvent.click(screen.getByRole('button', { name: 'Start flight' }));
    expect(header.className).toContain('opacity-15');
    fireEvent.click(screen.getByRole('button', { name: 'Land' }));
    expect(header.className).toContain('opacity-100');
  });

  it('pauses on a lost WebGL context and restarts with a fresh canvas', async () => {
    await openWithCanvas();
    expect(stub.mounts).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Lose context' }));
    expect(within(viewer()).getByText('The 3D view was paused')).toBeTruthy();
    fireEvent.click(within(viewer()).getByRole('button', { name: 'Restart the 3D view' }));
    await waitFor(() => expect(stub.mounts).toBe(2));
    expect(within(viewer()).queryByText('The 3D view was paused')).toBeNull();
  });

  it('falls back to the diagram when the renderer cannot start', async () => {
    stub.crash = true;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup(`/shows/${SHOW_ID}?view=B5`);
    await screen.findByRole('heading', { name: 'View from B5' });
    await act(() => Promise.resolve(stub.release()));
    expect(await within(viewer()).findByText(/couldn't start on this device/)).toBeTruthy();
    expect(within(viewer()).getByRole('img', { name: /Side view of the hall/ })).toBeTruthy();
    error.mockRestore();
  });

  it('falls back to a full-viewport overlay when element full screen is unavailable', async () => {
    await openWithCanvas();
    fireEvent.click(within(viewer()).getByRole('button', { name: 'Full screen' }));
    expect(viewer().className).toContain('fixed inset-0');
    expect(within(viewer()).getByRole('button', { name: 'Exit full screen' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(viewer().className).not.toContain('fixed inset-0');
  });
});
