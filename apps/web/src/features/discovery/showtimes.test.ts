import type { Showtime } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import {
  availabilityOf,
  filterShows,
  priceBandOf,
  readShowFilters,
  showtimesPath,
  timeOfDay,
  writeShowFilters,
} from './showtimes';

const NOW = new Date('2026-12-20T00:00:00Z');
const show = (overrides: Partial<Showtime> = {}): Showtime => ({
  id: 's1',
  startsAt: '2026-12-20T13:30:00Z', // 7:00 pm in India
  endsAt: '2026-12-20T16:00:00Z',
  format: '2D',
  status: 'ON_SALE',
  hall: { id: 'h1', name: 'Audi 1' },
  priceFrom: { amountMinor: 25000, currency: 'INR' },
  seatsAvailable: 150,
  seatsTotal: 200,
  ...overrides,
});

describe('availabilityOf', () => {
  it.each([
    [200, 200, 'available'],
    [100, 200, 'available'], // exactly half free
    [99, 200, 'filling'],
    [30, 200, 'filling'],
    [29, 200, 'nearly-full'], // under 15 %
    [10, 40, 'nearly-full'], // ten seats or fewer, whatever the share
    [1, 200, 'nearly-full'],
    [0, 200, 'unavailable'],
  ] as const)('%i of %i seats free is %s', (free, total, state) => {
    expect(availabilityOf(show({ seatsAvailable: free, seatsTotal: total }), NOW)).toBe(state);
  });

  it('treats closed, cancelled and started shows as unavailable', () => {
    expect(availabilityOf(show({ status: 'SALES_CLOSED' }), NOW)).toBe('unavailable');
    expect(availabilityOf(show({ status: 'CANCELLED' }), NOW)).toBe('unavailable');
    expect(availabilityOf(show(), new Date('2026-12-20T13:30:00Z'))).toBe('unavailable');
  });

  it('makes no claim when the inventory is empty', () => {
    expect(availabilityOf(show({ seatsAvailable: 0, seatsTotal: 0 }), NOW)).toBe('available');
  });
});

describe('timeOfDay', () => {
  it.each([
    ['2026-12-20T03:30:00Z', 'morning'], // 9:00 am IST
    ['2026-12-20T06:30:00Z', 'afternoon'], // 12:00 pm
    ['2026-12-20T10:29:00Z', 'afternoon'], // 3:59 pm
    ['2026-12-20T10:30:00Z', 'evening'], // 4:00 pm
    ['2026-12-20T14:30:00Z', 'night'], // 8:00 pm
    ['2026-12-20T19:00:00Z', 'night'], // 12:30 am the next day
  ] as const)('%s is %s in India', (iso, bucket) => {
    expect(timeOfDay(iso, 'Asia/Kolkata')).toBe(bucket);
  });

  it("uses the cinema's time zone, not the device's", () => {
    expect(timeOfDay('2026-12-20T09:00:00Z', 'Europe/London')).toBe('morning');
    expect(timeOfDay('2026-12-20T09:00:00Z', 'Asia/Kolkata')).toBe('afternoon');
  });
});

describe('filters', () => {
  const shows = [
    show({ id: 'evening-2d' }),
    show({
      id: 'morning-imax',
      format: 'IMAX',
      startsAt: '2026-12-20T03:30:00Z',
      priceFrom: { amountMinor: 52000, currency: 'INR' },
    }),
    show({ id: 'no-price', priceFrom: null }),
  ];
  const ids = (list: Showtime[]) => list.map((s) => s.id);

  it('keeps everything without filters', () => {
    expect(ids(filterShows(shows, { formats: [], prices: [], times: [] }, 'Asia/Kolkata'))).toEqual(
      ['evening-2d', 'morning-imax', 'no-price'],
    );
  });

  it('matches any value within a group and every group', () => {
    const tz = 'Asia/Kolkata';
    expect(ids(filterShows(shows, { formats: ['IMAX', '3D'], prices: [], times: [] }, tz))).toEqual(
      ['morning-imax'],
    );
    expect(
      ids(filterShows(shows, { formats: [], prices: ['200-350'], times: ['evening'] }, tz)),
    ).toEqual(['evening-2d']);
    expect(
      ids(filterShows(shows, { formats: ['IMAX'], prices: [], times: ['evening'] }, tz)),
    ).toEqual([]);
  });

  it('puts prices into bands by the cheapest seat', () => {
    expect(priceBandOf(19_999)).toBe('under-200');
    expect(priceBandOf(20_000)).toBe('200-350');
    expect(priceBandOf(50_000)).toBe('over-500');
  });

  it('round-trips through the URL and ignores unknown values', () => {
    const params = new URLSearchParams('view=shows&format=IMAX,8K&price=over-500&time=night,noon');
    const filters = readShowFilters(params);
    expect(filters).toEqual({ formats: ['IMAX'], prices: ['over-500'], times: ['night'] });
    expect(writeShowFilters(params, { ...filters, times: [] }).toString()).toBe(
      'view=shows&format=IMAX&price=over-500',
    );
  });

  it('builds show-times links', () => {
    expect(showtimesPath('ramayana-2026', { date: '2026-12-20', format: '4DX' })).toBe(
      '/movies/ramayana-2026/shows?date=2026-12-20&format=4DX',
    );
    expect(showtimesPath('ramayana-2026')).toBe('/movies/ramayana-2026/shows');
  });
});
