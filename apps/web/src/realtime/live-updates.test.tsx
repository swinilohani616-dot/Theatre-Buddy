import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { SeatMap } from '@theatre-buddy/contracts';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { seatingKeys } from '../api/seating';
import { FakeSocket } from '../test/fake-socket';
import { SHOW, SHOW_ID, PUNE } from '../test/fixtures';
import { makeLayout, makeSeatMap, PRICES } from '../test/layout-fixture';
import { mockApi, renderRoute } from '../test/render';
import { setLiveSocketFactory } from './live-socket';
import { applySeatDelta, useShowLiveUpdates } from './useShowLiveUpdates';

const snapshot = (version: number): SeatMap => ({
  showId: 's1',
  layoutId: 'l1',
  version,
  serverTime: '2026-12-20T10:00:00Z',
  seats: [
    ['a', 'A'],
    ['b', 'A'],
  ],
});

describe('applySeatDelta', () => {
  it('applies the next version only', () => {
    const result = applySeatDelta(snapshot(4), { showId: 's1', version: 5, changes: [['b', 'H']] });
    expect(result).toEqual({
      kind: 'applied',
      next: {
        ...snapshot(5),
        seats: [
          ['a', 'A'],
          ['b', 'H'],
        ],
      },
    });
  });

  it('ignores old or duplicate deltas and other shows', () => {
    expect(applySeatDelta(snapshot(4), { showId: 's1', version: 4, changes: [] }).kind).toBe(
      'ignore',
    );
    expect(applySeatDelta(snapshot(4), { showId: 's2', version: 5, changes: [] }).kind).toBe(
      'ignore',
    );
    expect(applySeatDelta(undefined, { showId: 's1', version: 5, changes: [] }).kind).toBe(
      'ignore',
    );
  });

  it('asks for a refetch on a gap', () => {
    expect(applySeatDelta(snapshot(4), { showId: 's1', version: 6, changes: [] }).kind).toBe(
      'refetch',
    );
  });
});

function setupHook(initial: SeatMap) {
  const socket = new FakeSocket();
  socket.acks['show:subscribe'] = () => ({
    ok: true,
    currentVersion: initial.version,
    resync: false,
  });
  setLiveSocketFactory(() => socket);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fetchSnapshot = vi.fn(() => Promise.resolve({ ...initial, version: 99 }));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    () => {
      useQuery({
        queryKey: seatingKeys.seatMap(initial.showId),
        queryFn: fetchSnapshot,
        initialData: initial,
        staleTime: Infinity,
      });
      return useShowLiveUpdates(initial.showId);
    },
    { wrapper },
  );
  const cached = () => queryClient.getQueryData<SeatMap>(seatingKeys.seatMap(initial.showId));
  return { socket, hook, cached, fetchSnapshot };
}

describe('useShowLiveUpdates', () => {
  it('subscribes on connect and patches the cache with a contiguous delta', async () => {
    const { socket, hook, cached, fetchSnapshot } = setupHook(snapshot(4));
    expect(hook.result.current).toBe('connecting');
    act(() => socket.serverConnect());
    await waitFor(() => expect(hook.result.current).toBe('live'));
    expect(socket.emitted).toContainEqual({
      event: 'show:subscribe',
      payload: { showId: 's1', knownVersion: 4 },
    });

    act(() =>
      socket.serverEmit('seat:status_changed', { showId: 's1', version: 5, changes: [['a', 'H']] }),
    );
    expect(cached()).toMatchObject({
      version: 5,
      seats: [
        ['a', 'H'],
        ['b', 'A'],
      ],
    });
    expect(fetchSnapshot).not.toHaveBeenCalled();
    // A repeat of the same delta changes nothing.
    act(() =>
      socket.serverEmit('seat:status_changed', { showId: 's1', version: 5, changes: [['a', 'A']] }),
    );
    expect(cached()?.seats[0]).toEqual(['a', 'H']);
  });

  it('refetches the snapshot on a gap instead of applying the delta', async () => {
    const { socket, hook, cached, fetchSnapshot } = setupHook(snapshot(4));
    act(() => socket.serverConnect());
    await waitFor(() => expect(hook.result.current).toBe('live'));
    act(() =>
      socket.serverEmit('seat:status_changed', { showId: 's1', version: 7, changes: [['a', 'H']] }),
    );
    await waitFor(() => expect(fetchSnapshot).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(cached()?.version).toBe(99));
  });

  it('refetches when the server asks for a resync, or the subscription is stale', async () => {
    const { socket, hook, fetchSnapshot } = setupHook(snapshot(4));
    socket.acks['show:subscribe'] = () => ({ ok: true, currentVersion: 9, resync: true });
    act(() => socket.serverConnect());
    await waitFor(() => expect(hook.result.current).toBe('live'));
    await waitFor(() => expect(fetchSnapshot).toHaveBeenCalledTimes(1));
    act(() => socket.serverEmit('show:resync_required', { showId: 's1', version: 120 }));
    await waitFor(() => expect(fetchSnapshot).toHaveBeenCalledTimes(2));
  });

  it('reports paused while disconnected and resubscribes on reconnect', async () => {
    const { socket, hook } = setupHook(snapshot(4));
    act(() => socket.serverConnect());
    await waitFor(() => expect(hook.result.current).toBe('live'));
    act(() => socket.serverDisconnect());
    expect(hook.result.current).toBe('paused');
    act(() => socket.serverConnect());
    await waitFor(() => expect(hook.result.current).toBe('live'));
    expect(socket.emitted.filter((e) => e.event === 'show:subscribe')).toHaveLength(2);
    hook.unmount();
    expect(socket.listenerCount('seat:status_changed')).toBe(0);
  });
});

describe('the seat map with live updates', () => {
  const layout = makeLayout();
  const show = { ...SHOW, layoutId: layout.id, prices: PRICES };

  it('greys out a seat taken elsewhere, and says when live updates pause', async () => {
    const socket = new FakeSocket();
    socket.acks['show:subscribe'] = () => ({ ok: true, currentVersion: 1, resync: false });
    setLiveSocketFactory(() => socket);
    let fetches = 0;
    mockApi({
      'GET /api/v1/cities': { body: [PUNE] },
      [`GET /api/v1/shows/${SHOW_ID}`]: { body: show },
      [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
      [`GET /api/v1/shows/${SHOW_ID}/seat-map`]: () => {
        fetches += 1;
        return { body: { ...makeSeatMap(layout), showId: SHOW_ID } };
      },
    });
    renderRoute(`/shows/${SHOW_ID}`);
    await screen.findByRole('group', { name: /Seat map/ });
    act(() => socket.serverConnect());
    await waitFor(() =>
      expect(socket.emitted.some((e) => e.event === 'show:subscribe')).toBe(true),
    );
    await act(() => Promise.resolve());

    const seat = () => document.querySelector('[data-seat="B5"]')!;
    expect(seat().getAttribute('aria-label')).toContain('available');
    act(() =>
      socket.serverEmit('seat:status_changed', {
        showId: SHOW_ID,
        version: 2,
        changes: [['seat-B5', 'H']],
      }),
    );
    await waitFor(() =>
      expect(seat().getAttribute('aria-label')).toContain('being booked by someone else'),
    );
    expect(fetches).toBe(1); // applied from the socket, no refetch

    expect(screen.queryByText(/Live updates paused/)).toBeNull();
    act(() => socket.serverDisconnect());
    expect(await screen.findByText(/Live updates paused/)).toBeTruthy();
  });
});
