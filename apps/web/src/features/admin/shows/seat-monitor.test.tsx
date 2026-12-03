import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ShowOccupancy } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { setLiveSocketFactory } from '../../../realtime/live-socket';
import { FakeSocket } from '../../../test/fake-socket';
import { makeSeatMap } from '../../../test/layout-fixture';
import { problem, renderRoute } from '../../../test/render';
import { adminLayout, mockAdminApi, SHOW_A, showDetail, signInAs } from './admin-fixtures';

const layout = adminLayout();
const seatMap = { ...makeSeatMap(layout, { B5: 'B', C1: 'X' }), showId: SHOW_A };
const counts = { total: 30, available: 28, held: 0, booked: 1, blocked: 1 };
const occupancy: ShowOccupancy = {
  showId: SHOW_A,
  version: 1,
  counts,
  byCategory: [],
  seats: [
    {
      state: 'B',
      seatId: 'seat-B5',
      label: 'B5',
      bookingId: 'booking-1',
      bookingRef: 'TB7K3M9Q',
      customerEmail: 'asha@example.com',
    },
    {
      state: 'X',
      seatId: 'seat-C1',
      label: 'C1',
      reason: 'BROKEN',
      note: 'Recliner jammed',
      blockedAt: '2026-12-19T09:00:00.000Z',
      blockedBy: 'manager@theatrebuddy.test',
    },
  ],
};

function setup(blockReplies: Parameters<typeof mockAdminApi>[0] = {}) {
  const socket = new FakeSocket();
  socket.acks['show:subscribe'] = () => ({ ok: true, currentVersion: 1, resync: false });
  setLiveSocketFactory(() => socket);
  signInAs('PLATFORM_ADMIN');
  const requests = mockAdminApi({
    [`GET /api/v1/admin/shows/${SHOW_A}`]: { body: showDetail() },
    [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
    [`GET /api/v1/admin/shows/${SHOW_A}/seat-map`]: { body: seatMap },
    [`GET /api/v1/admin/shows/${SHOW_A}/occupancy`]: { body: occupancy },
    ...blockReplies,
  });
  renderRoute(`/admin/shows/${SHOW_A}/seats`);
  return { socket, requests };
}

const seat = (label: string) => document.querySelector(`[data-seat="${label}"]`)!;

describe('live seat monitor', () => {
  it('shows who booked a seat and why a seat is blocked', async () => {
    setup();
    await screen.findByRole('group', { name: /Seat map/ });
    expect(seat('B5').getAttribute('aria-label')).toContain('booked');
    fireEvent.click(seat('B5'));
    const details = await screen.findByRole('region', { name: 'Seat B5' });
    expect(within(details).getByRole('link', { name: 'TB7K3M9Q' }).getAttribute('href')).toBe(
      '/admin/bookings/booking-1',
    );
    expect(within(details).getByText('asha@example.com')).toBeTruthy();

    fireEvent.click(seat('C1'));
    expect(await screen.findByText('Blocked: Broken seat')).toBeTruthy();
    expect(screen.getByText('“Recliner jammed”')).toBeTruthy();
  });

  it('applies live changes from the socket', async () => {
    const { socket } = setup();
    await screen.findByRole('group', { name: /Seat map/ });
    act(() => socket.serverConnect());
    expect(await screen.findByText('Live')).toBeTruthy();
    act(() =>
      socket.serverEmit('seat:status_changed', {
        showId: SHOW_A,
        version: 2,
        changes: [['seat-B4', 'H']],
      }),
    );
    await waitFor(() =>
      expect(seat('B4').getAttribute('aria-label')).toContain('being booked by someone else'),
    );
    act(() => socket.serverDisconnect());
    expect(await screen.findByText('Live updates paused')).toBeTruthy();
  });

  it('blocks seats, explaining seats a customer took first', async () => {
    let attempt = 0;
    const { requests } = setup({
      [`POST /api/v1/admin/shows/${SHOW_A}/seats/block`]: () => {
        attempt += 1;
        return attempt === 1
          ? problem(409, 'SEAT_UNAVAILABLE', { meta: { unavailableSeatIds: ['seat-B2'] } })
          : { body: { changedSeatIds: ['seat-B1'], version: 3 } };
      },
    });
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(seat('B1'));
    fireEvent.click(seat('B2'));
    fireEvent.click(seat('B5')); // booked: selected but cannot be blocked
    expect(screen.getByText(/3 selected \(1 held or booked/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'BROKEN' } });
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Torn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Block 2 seats' }));

    expect(
      await screen.findByText('B2 is held or booked by a customer and cannot be blocked.'),
    ).toBeTruthy();
    expect(requests.find((r) => r.path.endsWith('/seats/block'))?.body).toEqual({
      seatIds: ['seat-B1', 'seat-B2'],
      reason: 'BROKEN',
      note: 'Torn',
    });

    fireEvent.click(seat('B2')); // deselect the seat that was taken
    fireEvent.click(screen.getByRole('button', { name: 'Block 1 seat' }));
    expect(await screen.findByText('1 seat blocked.')).toBeTruthy();
  });

  it('hides blocking from staff who cannot manage the theatre', async () => {
    const socket = new FakeSocket();
    setLiveSocketFactory(() => socket);
    signInAs('STAFF');
    mockAdminApi({
      [`GET /api/v1/admin/shows/${SHOW_A}`]: { body: showDetail({ canManage: false }) },
      [`GET /api/v1/layouts/${layout.id}`]: { body: layout },
      [`GET /api/v1/admin/shows/${SHOW_A}/seat-map`]: { body: seatMap },
      [`GET /api/v1/admin/shows/${SHOW_A}/occupancy`]: { body: occupancy },
    });
    renderRoute(`/admin/shows/${SHOW_A}/seats`);
    await screen.findByRole('group', { name: /Seat map/ });
    fireEvent.click(seat('B1'));
    expect(await screen.findByRole('region', { name: 'Seat B1' })).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Block seats' })).toBeNull();
  });
});
