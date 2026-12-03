import fc from 'fast-check';
import type { ShowFormat } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { loadSnapshot } from '../catalog/snapshot.js';
import {
  formatFor,
  hallDaySchedule,
  SCHEDULE_RULES,
  toMinutes,
  type ScheduleFilm,
  type ScheduledShow,
  type ScheduleHall,
} from './bengaluru-schedule.js';
import { BENGALURU_VENUES } from './bengaluru-venues.js';

const snapshot = loadSnapshot();
const films = new Map<string, ScheduleFilm>(snapshot.films.map((f) => [f.slug, f]));

/** The database's occupancy rule: a show holds its hall until 15 min after it ends. */
const OCCUPANCY_BUFFER = 15;

function checkDay(shows: ScheduledShow[], hall: ScheduleHall) {
  expect(shows.length).toBeGreaterThanOrEqual(SCHEDULE_RULES.minShows);
  expect(shows.length).toBeLessThanOrEqual(SCHEDULE_RULES.maxShows);
  const first = toMinutes(shows[0]!.time);
  expect(first).toBeGreaterThanOrEqual(toMinutes(SCHEDULE_RULES.firstShowEarliest));
  expect(first).toBeLessThanOrEqual(toMinutes(SCHEDULE_RULES.firstShowLatest));
  expect(toMinutes(shows.at(-1)!.time)).toBeLessThanOrEqual(
    toMinutes(SCHEDULE_RULES.lastStartLatest),
  );
  for (let i = 1; i < shows.length; i++) {
    const previousEnd = toMinutes(shows[i - 1]!.time) + shows[i - 1]!.durationMinutes;
    const gap = toMinutes(shows[i]!.time) - previousEnd;
    expect(gap).toBeGreaterThanOrEqual(SCHEDULE_RULES.turnaroundMinutes);
    expect(gap).toBeGreaterThan(OCCUPANCY_BUFFER);
  }
  for (const show of shows) {
    expect(hall.formats).toContain(show.format);
    expect(films.get(show.filmSlug)!.showFormats).toContain(show.format);
    expect(hall.programme).toContain(show.filmSlug);
  }
}

describe('Bengaluru schedule generator', () => {
  const halls = BENGALURU_VENUES.flatMap((venue) =>
    venue.halls.map((hall) => ({
      name: `${venue.cinemaId}/${hall.name}`,
      hall: { formats: hall.formats, programme: hall.programme, singleScreen: venue.singleScreen },
    })),
  );

  it.each(halls.map((h, index) => ({ ...h, index })))(
    '$name gets 4–5 well-spaced shows a day for a week',
    ({ hall, index }) => {
      for (let day = 0; day < 7; day++) checkDay(hallDaySchedule(hall, films, index, day), hall);
    },
  );

  it('every programmed film is in the snapshot and playable in its hall', () => {
    for (const { name, hall } of halls) {
      for (const slug of hall.programme) {
        const film = films.get(slug);
        expect(film, `${name}: ${slug}`).toBeDefined();
        expect(formatFor(film!, hall), `${name}: ${slug}`).not.toBeNull();
      }
    }
  });

  it('plays premium formats only in matching halls and mixes languages across the city', () => {
    const languages = new Set<string>();
    const formats = new Set<ShowFormat>();
    halls.forEach(({ hall }, index) => {
      for (const show of hallDaySchedule(hall, films, index, 0)) {
        formats.add(show.format);
        languages.add(snapshot.films.find((f) => f.slug === show.filmSlug)!.language);
        if (show.format === 'IMAX') expect(hall.formats).toEqual(['IMAX']);
      }
    });
    expect(formats).toEqual(new Set(['2D', '3D', 'IMAX', '4DX']));
    expect([...languages].sort()).toEqual([
      'English',
      'Hindi',
      'Kannada',
      'Malayalam',
      'Tamil',
      'Telugu',
    ]);
  });

  it('is deterministic and varies between days', () => {
    const { hall } = halls[1]!;
    expect(hallDaySchedule(hall, films, 1, 3)).toEqual(hallDaySchedule(hall, films, 1, 3));
    const days = new Set(
      [0, 1, 2, 3, 4, 5, 6].map((d) => JSON.stringify(hallDaySchedule(hall, films, 1, d))),
    );
    expect(days.size).toBeGreaterThan(1);
  });

  it('schedules single screens from late morning, four shows a day', () => {
    const santosh = halls.find((h) => h.name.startsWith('santosh'))!;
    const shows = hallDaySchedule(santosh.hall, films, 0, 0);
    expect(shows[0]!.time).toBe(SCHEDULE_RULES.singleScreenFirstShow);
    expect(shows).toHaveLength(4);
  });

  it('holds for any mix of film lengths between 90 minutes and 3 h 15', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 90, max: 195 }), { minLength: 1, maxLength: 6 }),
        fc.nat(50),
        fc.nat(30),
        fc.boolean(),
        (runtimes, hallIndex, dayIndex, singleScreen) => {
          const pool = new Map<string, ScheduleFilm>(
            runtimes.map((d, i) => [
              `f${i}`,
              { slug: `f${i}`, durationMinutes: d, showFormats: ['2D'] },
            ]),
          );
          const hall: ScheduleHall = { formats: ['2D'], programme: [...pool.keys()], singleScreen };
          const shows = hallDaySchedule(hall, pool, hallIndex, dayIndex);
          expect(shows.length).toBeGreaterThanOrEqual(4);
          for (let i = 1; i < shows.length; i++) {
            const end = toMinutes(shows[i - 1]!.time) + shows[i - 1]!.durationMinutes;
            expect(toMinutes(shows[i]!.time) - end).toBeGreaterThanOrEqual(20);
          }
          expect(toMinutes(shows.at(-1)!.time)).toBeLessThanOrEqual(toMinutes('22:30'));
        },
      ),
      { numRuns: 500 },
    );
  });

  it('returns nothing for a hall with no playable film', () => {
    expect(hallDaySchedule({ formats: ['IMAX'], programme: ['eetha-2026'] }, films, 0, 0)).toEqual(
      [],
    );
  });
});
