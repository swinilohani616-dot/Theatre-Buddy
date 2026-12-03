import { fireEvent, screen, within } from '@testing-library/react';
import type { AdminOverview, User } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { applyAuthResponse } from '../../../auth/session';
import { USER } from '../../../test/fixtures';
import { mockApi, problem, renderRoute } from '../../../test/render';
import { barHeights, occupancyText, percent } from './overview-format';

function signIn(role: User['role']) {
  applyAuthResponse({ user: { ...USER, role }, accessToken: 'token', expiresIn: 900 });
}

const day = (date: string, grossMinor: number, bookings = 0, tickets = 0) => ({
  date,
  grossMinor,
  bookings,
  tickets,
});

const OVERVIEW: AdminOverview = {
  generatedAt: '2026-12-04T06:00:00Z',
  scope: { allTheatres: false, venueCount: 1 },
  today: { shows: 2, onSale: 1, cancelled: 1, seatsSold: 8, capacity: 62, occupancy: 8 / 62 },
  shows: [
    {
      id: 's1',
      // 09:30 UTC = 3:00 pm in Bengaluru.
      startsAt: '2026-12-04T09:30:00Z',
      status: 'ON_SALE',
      format: 'IMAX',
      eventTitle: 'Ramayana',
      venue: { id: 'v1', name: 'PVR Nexus', timezone: 'Asia/Kolkata' },
      hall: { id: 'h1', name: 'Audi 1' },
      capacity: 62,
      booked: 8,
      held: 3,
      occupancy: 8 / 62,
    },
    {
      id: 's2',
      startsAt: '2026-12-04T14:30:00Z',
      status: 'CANCELLED',
      format: '2D',
      eventTitle: 'Eetha',
      venue: { id: 'v1', name: 'PVR Nexus', timezone: 'Asia/Kolkata' },
      hall: { id: 'h2', name: 'Audi 2' },
      capacity: 0,
      booked: 0,
      held: 0,
      occupancy: null,
    },
  ],
  sales: [
    {
      currency: 'INR',
      today: { grossMinor: 100_000, bookings: 1, tickets: 5 },
      last7Days: { grossMinor: 130_000, bookings: 2, tickets: 7 },
      days: [
        day('2026-11-28', 0),
        day('2026-11-29', 0),
        day('2026-11-30', 0),
        day('2026-12-01', 0),
        day('2026-12-02', 30_000, 1, 2),
        day('2026-12-03', 0),
        day('2026-12-04', 100_000, 1, 5),
      ],
    },
  ],
};

function setup(reply: Parameters<typeof mockApi>[0][string]) {
  mockApi({
    'POST /api/v1/auth/refresh': problem(401, 'REFRESH_INVALID'),
    'GET /api/v1/admin/overview': reply,
  });
  return renderRoute('/admin');
}

describe('admin overview', () => {
  it('shows today’s numbers, sales and shows', async () => {
    signIn('STAFF');
    setup({ body: OVERVIEW });
    expect(await screen.findByText('Today at your theatre.')).toBeTruthy();
    const tile = (label: string) => screen.getByText(label).parentElement!.textContent;
    expect(tile('Shows today')).toBe('Shows today21 on sale, 1 cancelled');
    expect(tile('Occupancy today')).toBe('Occupancy today13 %8 of 62 seats sold');
    expect(tile('Sales today')).toContain('₹1,000.00');
    expect(tile('Sales, last 7 days')).toContain('₹1,300.00');
    expect(tile('Sales, last 7 days')).toContain('2 bookings, 7 tickets');

    const shows = screen.getByRole('table', { name: "Today's shows" });
    const [, first, second] = within(shows).getAllByRole('row');
    expect(first!.textContent).toContain('3:00 pm');
    expect(first!.textContent).toContain('13 % 8 of 62 seats, 3 being reserved');
    expect(second!.textContent).toContain('Cancelled');
    expect(second!.textContent).toContain('Not on sale yet');

    // The chart: each bar names its day and value; hovering shows the details.
    const bar = screen.getByRole('button', { name: /Wed 2: ₹300\.00/ });
    fireEvent.mouseEnter(bar);
    expect(screen.getByText(/₹300\.00 from 1 bookings, 2 tickets/)).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Sales per day (INR)' })).toBeTruthy();
  });

  it('handles staff without theatres, and empty days', async () => {
    signIn('STAFF');
    setup({
      body: {
        ...OVERVIEW,
        scope: { allTheatres: false, venueCount: 0 },
        shows: [],
        sales: [],
      },
    });
    expect(await screen.findByText("You don't have a theatre yet")).toBeTruthy();
  });

  it('says when there are no shows or sales today', async () => {
    signIn('PLATFORM_ADMIN');
    setup({
      body: {
        ...OVERVIEW,
        scope: { allTheatres: true, venueCount: 10 },
        today: { shows: 0, onSale: 0, cancelled: 0, seatsSold: 0, capacity: 0, occupancy: null },
        shows: [],
        sales: [],
      },
    });
    expect(await screen.findByText('Today across all 10 theatres.')).toBeTruthy();
    expect(screen.getByText('No shows today')).toBeTruthy();
    expect(screen.getByText('No sales in the last 7 days')).toBeTruthy();
  });

  it('offers a retry when loading fails', async () => {
    signIn('STAFF');
    setup(problem(500, 'INTERNAL'));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('overview formatting', () => {
  it('formats shares and scales bars to the busiest day', () => {
    expect(percent(null)).toBe('–');
    expect(percent(0.126)).toBe('13 %');
    expect(barHeights(OVERVIEW.sales[0]!.days)).toEqual([0, 0, 0, 0, 0.3, 0, 1]);
    expect(barHeights([day('2026-12-01', 0)])).toEqual([0]);
    expect(occupancyText(0, 0)).toBe('Not on sale yet');
  });
});
