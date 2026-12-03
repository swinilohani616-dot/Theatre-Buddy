import {
  scheduleShowsRequestSchema,
  type ScheduleShowsRequest,
  type ShowFormat,
} from '@theatre-buddy/contracts';
import { parsePriceDraft, type PriceDraft } from '../model';

/** The scheduler form's state and its validation (pure, unit tested). */

export interface ScheduleDraft {
  venueId: string;
  hallId: string;
  eventId: string;
  format: ShowFormat | '';
  startDate: string;
  endDate: string;
  times: string[];
  daysOfWeek: number[];
  prices: PriceDraft;
}

export const WEEKDAYS = [
  { day: 1, short: 'Mon', name: 'Monday' },
  { day: 2, short: 'Tue', name: 'Tuesday' },
  { day: 3, short: 'Wed', name: 'Wednesday' },
  { day: 4, short: 'Thu', name: 'Thursday' },
  { day: 5, short: 'Fri', name: 'Friday' },
  { day: 6, short: 'Sat', name: 'Saturday' },
  { day: 7, short: 'Sun', name: 'Sunday' },
];

export const emptyDraft = (today: string): ScheduleDraft => ({
  venueId: '',
  hallId: '',
  eventId: '',
  format: '',
  startDate: today,
  endDate: today,
  times: ['18:00'],
  daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
  prices: {},
});

/** Field errors keyed by field name ("times.1" for the second time, "price:<id>" for prices). */
export type ScheduleErrors = Record<string, string>;

/**
 * Validates the draft with the API's own schema, so the form and the server agree on every
 * rule (dates, time format, range length, duplicate times).
 */
export function validateSchedule(
  draft: ScheduleDraft,
): { ok: true; request: ScheduleShowsRequest } | { ok: false; errors: ScheduleErrors } {
  const errors: ScheduleErrors = {};
  if (!draft.venueId) errors.venueId = 'Choose a theatre';
  // Object-level rules only run once every field parses, so the date order is checked here too.
  if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
    errors.endDate = 'Must be on or after the first day';
  }
  const priced = parsePriceDraft(draft.prices);
  for (const [id, message] of Object.entries(priced.errors)) errors[`price:${id}`] = message;

  const parsed = scheduleShowsRequestSchema.safeParse({
    eventId: draft.eventId,
    hallId: draft.hallId,
    format: draft.format,
    startDate: draft.startDate,
    endDate: draft.endDate,
    times: draft.times.map((t) => t.trim()),
    daysOfWeek: draft.daysOfWeek,
    ...(priced.prices.length > 0 && { prices: priced.prices }),
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.');
      errors[key] ??= FRIENDLY[String(issue.path[0])] ?? issue.message;
      if (issue.path[0] === 'times' && issue.path.length > 1) errors[key] = issue.message;
    }
  }
  if (Object.keys(errors).length > 0 || !parsed.success) return { ok: false, errors };
  return { ok: true, request: parsed.data };
}

const FRIENDLY: Record<string, string> = {
  eventId: 'Choose a film',
  hallId: 'Choose a hall',
  format: 'Choose a format',
  startDate: 'Enter the first day',
  daysOfWeek: 'Choose at least one weekday',
};
