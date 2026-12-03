import { describe, expect, it } from 'vitest';
import {
  buildOverview,
  localDate,
  minusDays,
  type OverviewShowRow,
  salesSeries,
} from './overview.js';

const show = (overrides: Partial<OverviewShowRow>): OverviewShowRow => ({
  id: 's1',
  startsAt: new Date('2026-12-04T09:00:00Z'),
  status: 'ON_SALE',
  format: '2D',
  eventTitle: 'Film',
  venueId: 'v1',
  venueName: 'Galaxy',
  venueTimeZone: 'Asia/Kolkata',
  hallId: 'h1',
  hallName: 'Audi 1',
  capacity: 100,
  booked: 25,
  held: 3,
  ...overrides,
});

describe('overview dates', () => {
  it('formats the local date in a time zone', () => {
    // 20:00 UTC on 3 Dec is already 4 Dec in Kolkata (+05:30).
    expect(localDate(new Date('2026-12-03T20:00:00Z'), 'Asia/Kolkata')).toBe('2026-12-04');
    expect(localDate(new Date('2026-12-03T20:00:00Z'), 'UTC')).toBe('2026-12-03');
  });

  it('subtracts calendar days across month ends', () => {
    expect(minusDays('2026-12-04', 6)).toBe('2026-11-28');
    expect(minusDays('2026-03-01', 1)).toBe('2026-02-28');
  });
});

describe('salesSeries', () => {
  it('builds a 7-day series per currency with today last', () => {
    const [inr] = salesSeries(
      [
        { currency: 'INR', daysAgo: 0, bookings: 2, grossMinor: 50_000, tickets: 5 },
        { currency: 'INR', daysAgo: 6, bookings: 1, grossMinor: 10_000, tickets: 2 },
        { currency: 'INR', daysAgo: 7, bookings: 9, grossMinor: 99_999, tickets: 9 },
      ],
      '2026-12-04',
    );
    expect(inr!.days.map((d) => d.date)).toEqual([
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);
    expect(inr!.today).toEqual({ grossMinor: 50_000, bookings: 2, tickets: 5 });
    expect(inr!.days[0]).toMatchObject({ grossMinor: 10_000, bookings: 1 });
    // Rows older than the window are ignored.
    expect(inr!.last7Days).toEqual({ grossMinor: 60_000, bookings: 3, tickets: 7 });
  });

  it('keeps currencies apart and merges rows of the same day', () => {
    const series = salesSeries(
      [
        { currency: 'USD', daysAgo: 1, bookings: 1, grossMinor: 100, tickets: 1 },
        { currency: 'INR', daysAgo: 1, bookings: 1, grossMinor: 200, tickets: 1 },
        { currency: 'INR', daysAgo: 1, bookings: 2, grossMinor: 300, tickets: 4 },
      ],
      '2026-12-04',
    );
    expect(series.map((s) => s.currency)).toEqual(['INR', 'USD']);
    expect(series[0]!.days[5]).toMatchObject({ grossMinor: 500, bookings: 3, tickets: 5 });
    expect(series[0]!.today).toEqual({ grossMinor: 0, bookings: 0, tickets: 0 });
  });

  it('is empty without sales', () => {
    expect(salesSeries([], '2026-12-04')).toEqual([]);
  });
});

describe('buildOverview', () => {
  it('totals occupancy over live shows only', () => {
    const overview = buildOverview({
      now: new Date('2026-12-04T06:00:00Z'),
      today: '2026-12-04',
      allTheatres: true,
      venueCount: 2,
      shows: [
        show({ id: 'a', capacity: 100, booked: 25 }),
        show({ id: 'b', capacity: 50, booked: 50, status: 'SALES_CLOSED' }),
        show({ id: 'c', capacity: 80, booked: 0, status: 'CANCELLED' }),
        show({ id: 'd', capacity: 0, booked: 0, status: 'SCHEDULED' }),
      ],
      sales: [],
    });
    expect(overview.today).toEqual({
      shows: 4,
      onSale: 1,
      cancelled: 1,
      seatsSold: 75,
      capacity: 150,
      occupancy: 0.5,
    });
    expect(overview.shows.map((s) => s.occupancy)).toEqual([0.25, 1, 0, null]);
    expect(overview.scope).toEqual({ allTheatres: true, venueCount: 2 });
  });

  it('reports no occupancy when nothing is on sale', () => {
    const overview = buildOverview({
      now: new Date(),
      today: '2026-12-04',
      allTheatres: false,
      venueCount: 0,
      shows: [],
      sales: [],
    });
    expect(overview.today.occupancy).toBeNull();
    expect(overview.shows).toEqual([]);
  });
});
