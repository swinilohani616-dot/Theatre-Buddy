import { describe, expect, it } from 'vitest';
import {
  classifyOccurrences,
  datesBetween,
  expandRecurrence,
  hallTimesOverlap,
  isoWeekday,
  offsetMinutes,
  zonedTimeToUtc,
  type ExistingShow,
} from './recurrence.js';

const IST = 'Asia/Kolkata';

describe('zonedTimeToUtc', () => {
  it('converts IST wall-clock times (no daylight saving, +05:30 all year)', () => {
    expect(zonedTimeToUtc('2026-12-20', '18:30', IST).toISOString()).toBe(
      '2026-12-20T13:00:00.000Z',
    );
    // Early-morning shows fall on the previous UTC day.
    expect(zonedTimeToUtc('2026-12-21', '02:00', IST).toISOString()).toBe(
      '2026-12-20T20:30:00.000Z',
    );
    // Midsummer: the same offset (IST never changes).
    expect(zonedTimeToUtc('2026-06-21', '18:30', IST).toISOString()).toBe(
      '2026-06-21T13:00:00.000Z',
    );
    expect(offsetMinutes(Date.parse('2026-03-29T12:00:00Z'), IST)).toBe(330);
  });

  it('handles daylight saving elsewhere (Europe/London)', () => {
    const london = 'Europe/London';
    expect(zonedTimeToUtc('2026-01-10', '19:00', london).toISOString()).toBe(
      '2026-01-10T19:00:00.000Z',
    );
    expect(zonedTimeToUtc('2026-07-10', '19:00', london).toISOString()).toBe(
      '2026-07-10T18:00:00.000Z',
    );
    // 01:30 on 29 March 2026 does not exist (clocks go 01:00 → 02:00): lands after the gap.
    expect(zonedTimeToUtc('2026-03-29', '01:30', london).toISOString()).toBe(
      '2026-03-29T01:30:00.000Z',
    );
    // 01:30 on 25 October 2026 happens twice: the first one is taken.
    expect(zonedTimeToUtc('2026-10-25', '01:30', london).toISOString()).toBe(
      '2026-10-25T00:30:00.000Z',
    );
  });
});

describe('calendar helpers', () => {
  it('numbers weekdays the ISO way', () => {
    expect(isoWeekday('2026-12-21')).toBe(1); // Monday
    expect(isoWeekday('2026-12-27')).toBe(7); // Sunday
  });

  it('lists dates inclusively, across month and year ends', () => {
    expect(datesBetween('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(datesBetween('2026-12-20', '2026-12-20')).toEqual(['2026-12-20']);
  });
});

describe('expandRecurrence', () => {
  it('creates every chosen time on every chosen weekday, in start order', () => {
    const list = expandRecurrence({
      startDate: '2026-12-21', // Monday
      endDate: '2026-12-27', // Sunday
      times: ['18:30', '10:00'],
      daysOfWeek: [6, 7],
      timeZone: IST,
      durationMinutes: 150,
    });
    expect(list.map((o) => `${o.localDate} ${o.localTime}`)).toEqual([
      '2026-12-26 10:00',
      '2026-12-26 18:30',
      '2026-12-27 10:00',
      '2026-12-27 18:30',
    ]);
    expect(list[0]!.startsAt.toISOString()).toBe('2026-12-26T04:30:00.000Z');
    expect(list[0]!.endsAt.toISOString()).toBe('2026-12-26T07:00:00.000Z');
  });

  it('is empty when no day of the range is chosen', () => {
    expect(
      expandRecurrence({
        startDate: '2026-12-21',
        endDate: '2026-12-22',
        times: ['10:00'],
        daysOfWeek: [7],
        timeZone: IST,
        durationMinutes: 90,
      }),
    ).toEqual([]);
  });
});

describe('classifyOccurrences', () => {
  const at = (iso: string, minutes: number) => ({
    localDate: iso.slice(0, 10),
    localTime: iso.slice(11, 16),
    startsAt: new Date(iso),
    endsAt: new Date(Date.parse(iso) + minutes * 60_000),
  });
  const existing: ExistingShow = {
    showId: 'show-1',
    eventTitle: 'Dune',
    startsAt: new Date('2026-12-20T10:00:00Z'),
    endsAt: new Date('2026-12-20T12:00:00Z'),
  };
  const now = new Date('2026-12-19T00:00:00Z');

  it('uses the exclusion constraint rule: end plus 15 minutes, half-open', () => {
    // Starts exactly when the turnaround ends: allowed.
    expect(hallTimesOverlap(existing, at('2026-12-20T12:15:00Z', 60))).toBe(false);
    // One minute earlier: a clash.
    expect(hallTimesOverlap(existing, at('2026-12-20T12:14:00Z', 60))).toBe(true);
    // Ends (plus turnaround) exactly when the existing show starts: allowed.
    expect(hallTimesOverlap(existing, at('2026-12-20T08:45:00Z', 60))).toBe(false);
    expect(hallTimesOverlap(existing, at('2026-12-20T08:46:00Z', 60))).toBe(true);
  });

  it('skips past times, clashes with existing shows and clashes within the request', () => {
    const result = classifyOccurrences(
      [
        at('2026-12-18T10:00:00Z', 60), // in the past
        at('2026-12-20T11:00:00Z', 60), // overlaps Dune
        at('2026-12-20T13:00:00Z', 120), // fine
        at('2026-12-20T14:00:00Z', 60), // overlaps the 13:00 one of this request
        at('2026-12-20T15:15:00Z', 60), // fine (13:00 + 120 + 15)
      ],
      [existing],
      now,
    );
    expect(result.map((o) => o.skipReason)).toEqual([
      'IN_THE_PAST',
      'HALL_OVERLAP',
      null,
      'OVERLAPS_REQUEST',
      null,
    ]);
    expect(result[1]!.clashesWith?.showId).toBe('show-1');
  });
});
