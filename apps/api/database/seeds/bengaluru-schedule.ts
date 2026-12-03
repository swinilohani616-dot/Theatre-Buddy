/**
 * GENERATED show times. There is no public showtime API for Indian cinemas (BookMyShow and
 * District are partner-only and are not scraped), so schedules are generated from patterns
 * seen in District listings on 4 Dec 2026 (bengaluru-research.json → schedules):
 *   - first show 08:10–10:30, last show starting 22:00–22:30 at the latest;
 *   - 4–5 shows per screen per day (4 for 3-hour films, 5 for ~2–2.5-hour films);
 *   - shows back to back: runtime + ~20 min turnaround (cleaning, ads and trailers are inside
 *     the gap; Indian runtimes already include the interval, so none is added);
 *   - single screens: ~4 shows from late morning (assumed traditional pattern).
 * Deterministic: the same inputs always give the same schedule.
 */
import type { ShowFormat } from '@theatre-buddy/contracts';

export const SCHEDULE_RULES = {
  firstShowEarliest: '08:10',
  firstShowLatest: '10:30',
  lastStartLatest: '22:30',
  /** Earliest last start the spreading aims for, so halls are not idle all evening. */
  lastStartTarget: '21:30',
  turnaroundMinutes: 20,
  minShows: 4,
  maxShows: 5,
  singleScreenFirstShow: '10:30',
  singleScreenMaxShows: 4,
  stepMinutes: 5,
} as const;

/** Best experience first: a film shown in a hall uses the best format both support. */
const FORMAT_PREFERENCE: ShowFormat[] = ['IMAX', '4DX', '3D', '2D'];

export interface ScheduleFilm {
  slug: string;
  durationMinutes: number;
  showFormats: ShowFormat[];
}

export interface ScheduleHall {
  formats: ShowFormat[];
  /** Film slugs this hall rotates through, in order. */
  programme: string[];
  singleScreen?: boolean;
}

export interface ScheduledShow {
  time: string;
  filmSlug: string;
  format: ShowFormat;
  durationMinutes: number;
}

export const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h! * 60 + m!;
};
export const toTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const roundUp = (minutes: number, step: number) => Math.ceil(minutes / step) * step;

export function formatFor(film: ScheduleFilm, hall: ScheduleHall): ShowFormat | null {
  return (
    FORMAT_PREFERENCE.find((f) => hall.formats.includes(f) && film.showFormats.includes(f)) ?? null
  );
}

/** Programme films that can play in the hall (some format in common). */
export function eligibleFilms(
  hall: ScheduleHall,
  films: Map<string, ScheduleFilm>,
): ScheduleFilm[] {
  return hall.programme
    .map((slug) => films.get(slug))
    .filter((film): film is ScheduleFilm => film !== undefined && formatFor(film, hall) !== null);
}

/** Small deterministic hash, so each hall/day gets a different but repeatable first show. */
function mix(...values: number[]): number {
  let h = 2166136261;
  for (const v of values) {
    h ^= v;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * One hall's shows for one day. `hallIndex` and `dayIndex` vary the first show and the film
 * rotation so neighbouring halls and days differ.
 */
export function hallDaySchedule(
  hall: ScheduleHall,
  films: Map<string, ScheduleFilm>,
  hallIndex: number,
  dayIndex: number,
): ScheduledShow[] {
  const eligible = eligibleFilms(hall, films);
  if (eligible.length === 0) return [];
  const R = SCHEDULE_RULES;
  const step = R.stepMinutes;
  const lastLatest = toMinutes(R.lastStartLatest);
  const maxShows = hall.singleScreen ? R.singleScreenMaxShows : R.maxShows;

  const earliest = toMinutes(R.firstShowEarliest);
  const windowSlots = (toMinutes(R.firstShowLatest) - earliest) / step + 1;
  const first = hall.singleScreen
    ? toMinutes(R.singleScreenFirstShow)
    : earliest + (mix(hallIndex, dayIndex) % windowSlots) * step;

  const filmAt = (slot: number) => eligible[(dayIndex + hallIndex + slot) % eligible.length]!;
  const gapAfter = (film: ScheduleFilm) =>
    roundUp(film.durationMinutes + R.turnaroundMinutes, step);

  // Tightest sequence first: as many shows as fit before the last-start limit.
  const plan: ScheduleFilm[] = [];
  let start = first;
  while (plan.length < maxShows) {
    const film = filmAt(plan.length);
    if (start > lastLatest) break;
    plan.push(film);
    start += gapAfter(film);
  }
  // If an early-window start would allow one more show, the caller still gets ≥ minShows:
  // even the longest film (195 min) fits 4 times between 10:30 and 22:30.
  const starts = [first];
  for (let i = 1; i < plan.length; i++) starts.push(starts[i - 1]! + gapAfter(plan[i - 1]!));

  // Spread spare evening time evenly between shows (cinemas rarely end at 17:00).
  const lastStart = starts[starts.length - 1]!;
  const target = Math.max(
    toMinutes(R.lastStartTarget) + (mix(dayIndex, hallIndex, 7) % 7) * step,
    lastStart,
  );
  const spare = Math.min(target, lastLatest) - lastStart;
  if (spare > 0 && starts.length > 1) {
    const extra = Math.floor(spare / (starts.length - 1) / step) * step;
    for (let i = 1; i < starts.length; i++) starts[i] = starts[i]! + extra * i;
  }

  return plan.map((film, i) => ({
    time: toTime(starts[i]!),
    filmSlug: film.slug,
    format: formatFor(film, hall)!,
    durationMinutes: film.durationMinutes,
  }));
}
