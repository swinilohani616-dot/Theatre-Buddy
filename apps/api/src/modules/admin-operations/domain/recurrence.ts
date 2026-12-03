import type { ScheduleSkipReason } from '@theatre-buddy/contracts';

/**
 * Recurring show schedules (docs/04 §11 "body may contain a recurrence"), as pure functions:
 * "every Mon–Fri at 10:00 and 18:30 from 20 to 31 December in the theatre's time zone"
 * becomes a list of UTC instants, each checked against the hall-overlap rule before anything
 * is written. The database's exclusion constraint stays the final word (docs/03 §5); this
 * only lets the operator see the clashes before creating.
 */

/** The hall needs this long between one show's end and the next start (migration 0004). */
export const TURNAROUND_MINUTES = 15;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

function parseDate(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y!, m!, d!];
}

function parseTime(time: string): [number, number] {
  const [h, m] = time.split(':').map(Number);
  return [h!, m!];
}

/** UTC offset of `timeZone` at an instant, in minutes (IST: +330). */
export function offsetMinutes(instantMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instantMs));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)!.value);
  const wallClockAsUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return Math.round((wallClockAsUtc - Math.floor(instantMs / 1000) * 1000) / MINUTE_MS);
}

/**
 * The instant at which the wall clock in `timeZone` shows `date` `time`. Works for any IANA
 * zone: the offset is looked up for the day before and after, and the candidate whose wall
 * clock really matches is taken (the earlier one when a time repeats as clocks go back).
 * A time skipped as clocks go forward is read with the offset from before the change, so it
 * lands just after the gap (02:30 becomes 03:30), like calendar apps do. India (IST, +05:30)
 * has no daylight saving, so there every local time maps to exactly one instant.
 */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = parseDate(date);
  const [hh, mm] = parseTime(time);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const offsets = [
    ...new Set([offsetMinutes(wall - DAY_MS, timeZone), offsetMinutes(wall + DAY_MS, timeZone)]),
  ];
  const matching = offsets
    .map((offset) => wall - offset * MINUTE_MS)
    .filter((instant) => instant + offsetMinutes(instant, timeZone) * MINUTE_MS === wall)
    .sort((a, b) => a - b);
  return new Date(matching[0] ?? wall - offsets[0]! * MINUTE_MS);
}

/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

/** Calendar dates from `start` to `end` inclusive (YYYY-MM-DD). */
export function datesBetween(start: string, end: string): string[] {
  const [sy, sm, sd] = parseDate(start);
  const [ey, em, ed] = parseDate(end);
  const dates: string[] = [];
  for (let t = Date.UTC(sy, sm - 1, sd); t <= Date.UTC(ey, em - 1, ed); t += DAY_MS) {
    dates.push(new Date(t).toISOString().slice(0, 10));
  }
  return dates;
}

export interface RecurrenceRule {
  startDate: string;
  endDate: string;
  times: readonly string[];
  daysOfWeek: readonly number[];
  timeZone: string;
  durationMinutes: number;
}

export interface Occurrence {
  localDate: string;
  localTime: string;
  startsAt: Date;
  endsAt: Date;
}

/** Every show the rule describes, in start order. */
export function expandRecurrence(rule: RecurrenceRule): Occurrence[] {
  const days = new Set(rule.daysOfWeek);
  const occurrences: Occurrence[] = [];
  for (const localDate of datesBetween(rule.startDate, rule.endDate)) {
    if (!days.has(isoWeekday(localDate))) continue;
    for (const localTime of rule.times) {
      const startsAt = zonedTimeToUtc(localDate, localTime, rule.timeZone);
      occurrences.push({
        localDate,
        localTime,
        startsAt,
        endsAt: new Date(startsAt.getTime() + rule.durationMinutes * MINUTE_MS),
      });
    }
  }
  return occurrences.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

export interface ExistingShow {
  showId: string;
  eventTitle: string;
  startsAt: Date;
  endsAt: Date;
}

export interface ClassifiedOccurrence extends Occurrence {
  skipReason: ScheduleSkipReason | null;
  clashesWith: ExistingShow | null;
}

/**
 * Same rule as the `shows_no_overlap` exclusion constraint: the hall is busy from a show's
 * start until its end plus the turnaround, as a half-open range.
 */
export function hallTimesOverlap(
  a: { startsAt: Date; endsAt: Date },
  b: { startsAt: Date; endsAt: Date },
): boolean {
  const turnaround = TURNAROUND_MINUTES * MINUTE_MS;
  return (
    a.startsAt.getTime() < b.endsAt.getTime() + turnaround &&
    b.startsAt.getTime() < a.endsAt.getTime() + turnaround
  );
}

/**
 * Decides for each occurrence whether it can be created: not in the past, not overlapping a
 * live show already in the hall, and not overlapping an earlier occurrence of the same
 * request (for example two times too close for the film's length). Occurrences are taken in
 * start order, so of two clashing request times the earlier one is kept.
 */
export function classifyOccurrences(
  occurrences: readonly Occurrence[],
  existing: readonly ExistingShow[],
  now: Date,
): ClassifiedOccurrence[] {
  const accepted: Occurrence[] = [];
  return occurrences.map((occurrence) => {
    if (occurrence.startsAt.getTime() <= now.getTime()) {
      return { ...occurrence, skipReason: 'IN_THE_PAST', clashesWith: null };
    }
    const clash = existing.find((show) => hallTimesOverlap(show, occurrence));
    if (clash) return { ...occurrence, skipReason: 'HALL_OVERLAP', clashesWith: clash };
    if (accepted.some((other) => hallTimesOverlap(other, occurrence))) {
      return { ...occurrence, skipReason: 'OVERLAPS_REQUEST', clashesWith: null };
    }
    accepted.push(occurrence);
    return { ...occurrence, skipReason: null, clashesWith: null };
  });
}
