import { SHOW_FORMATS, type ShowFormat, type Showtime } from '@theatre-buddy/contracts';

/**
 * Show-time chip logic: availability state, time of day and the show-time filters.
 * Pure functions so the rules are tested once and shared by every page with chips.
 */

export type Availability = 'available' | 'filling' | 'nearly-full' | 'unavailable';

/** Below this share of free seats a show is "filling fast". */
export const FILLING_FAST_BELOW = 0.5;
/** Below this share (or this many seats) a show is "almost full". */
export const NEARLY_FULL_BELOW = 0.15;
export const NEARLY_FULL_SEATS = 10;

export const AVAILABILITY_LABELS: Record<Availability, string> = {
  available: 'Available',
  filling: 'Filling fast',
  'nearly-full': 'Almost full',
  unavailable: 'Not available',
};

export function availabilityOf(
  show: Pick<Showtime, 'status' | 'startsAt' | 'seatsAvailable' | 'seatsTotal'>,
  now: Date = new Date(),
): Availability {
  if (show.status !== 'ON_SALE') return 'unavailable';
  if (new Date(show.startsAt).getTime() <= now.getTime()) return 'unavailable';
  // No inventory yet (should not happen for on-sale shows): treat as open, without a claim.
  if (show.seatsTotal === 0) return 'available';
  if (show.seatsAvailable === 0) return 'unavailable';
  const share = show.seatsAvailable / show.seatsTotal;
  if (share < NEARLY_FULL_BELOW || show.seatsAvailable <= NEARLY_FULL_SEATS) return 'nearly-full';
  if (share < FILLING_FAST_BELOW) return 'filling';
  return 'available';
}

export const TIMES_OF_DAY = ['morning', 'afternoon', 'evening', 'night'] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, { label: string; range: string }> = {
  morning: { label: 'Morning', range: 'before 12 pm' },
  afternoon: { label: 'Afternoon', range: '12 pm to 4 pm' },
  evening: { label: 'Evening', range: '4 pm to 8 pm' },
  night: { label: 'Night', range: 'after 8 pm' },
};

/** Hour of the show in the theatre's time zone, bucketed. */
export function timeOfDay(iso: string, timeZone: string): TimeOfDay {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(
      new Date(iso),
    ),
  );
  // en-GB renders midnight as 00 (some engines as 24).
  const h = hour % 24;
  if (h < 5 || h >= 20) return 'night';
  if (h < 12) return 'morning';
  if (h < 16) return 'afternoon';
  return 'evening';
}

/** Price bands for the "price range" filter, by the cheapest seat of a show (minor units). */
export const PRICE_BANDS = [
  { id: 'under-200', label: 'Under ₹200', min: 0, max: 20_000 },
  { id: '200-350', label: '₹200 to ₹350', min: 20_000, max: 35_000 },
  { id: '350-500', label: '₹350 to ₹500', min: 35_000, max: 50_000 },
  { id: 'over-500', label: 'Over ₹500', min: 50_000, max: Number.POSITIVE_INFINITY },
] as const;
export type PriceBand = (typeof PRICE_BANDS)[number]['id'];

export function priceBandOf(amountMinor: number): PriceBand {
  return PRICE_BANDS.find((band) => amountMinor >= band.min && amountMinor < band.max)!.id;
}

export interface ShowFilters {
  formats: ShowFormat[];
  prices: PriceBand[];
  times: TimeOfDay[];
}

export const NO_FILTERS: ShowFilters = { formats: [], prices: [], times: [] };

export function hasFilters(filters: ShowFilters): boolean {
  return filters.formats.length + filters.prices.length + filters.times.length > 0;
}

/** Keeps shows matching every active filter group (any value within a group). */
export function filterShows<T extends Showtime>(
  shows: T[],
  filters: ShowFilters,
  timeZone: string,
): T[] {
  return shows.filter(
    (show) =>
      (filters.formats.length === 0 || filters.formats.includes(show.format)) &&
      (filters.times.length === 0 || filters.times.includes(timeOfDay(show.startsAt, timeZone))) &&
      (filters.prices.length === 0 ||
        (show.priceFrom !== null &&
          filters.prices.includes(priceBandOf(show.priceFrom.amountMinor)))),
  );
}

function parseList<T extends string>(value: string | null, allowed: readonly T[]): T[] {
  if (!value) return [];
  const parts = value.split(',');
  return allowed.filter((item) => parts.includes(item));
}

/** Reads filters from `?format=IMAX,3D&price=under-200&time=evening`. */
export function readShowFilters(params: URLSearchParams): ShowFilters {
  return {
    formats: parseList(params.get('format'), SHOW_FORMATS),
    prices: parseList(
      params.get('price'),
      PRICE_BANDS.map((b) => b.id),
    ),
    times: parseList(params.get('time'), TIMES_OF_DAY),
  };
}

/** Writes filters into a copy of `params` (empty groups are removed). */
export function writeShowFilters(params: URLSearchParams, filters: ShowFilters): URLSearchParams {
  const copy = new URLSearchParams(params);
  const set = (key: string, values: string[]) => {
    if (values.length) copy.set(key, values.join(','));
    else copy.delete(key);
  };
  set('format', filters.formats);
  set('price', filters.prices);
  set('time', filters.times);
  return copy;
}

export function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** URL of a film's show-times page. */
export function showtimesPath(
  slug: string,
  options: { date?: string | undefined; format?: ShowFormat | undefined } = {},
): string {
  const params = new URLSearchParams();
  if (options.date) params.set('date', options.date);
  if (options.format) params.set('format', options.format);
  const query = params.toString();
  return `/movies/${encodeURIComponent(slug)}/shows${query ? `?${query}` : ''}`;
}

/** "today", "tomorrow" or "on Sat 20 Dec", from `relativeDayLabel`. */
export function dayPhrase(relativeDay: string): string {
  return relativeDay === 'Today' || relativeDay === 'Tomorrow'
    ? relativeDay.toLowerCase()
    : `on ${relativeDay}`;
}
