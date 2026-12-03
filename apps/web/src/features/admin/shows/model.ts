import type {
  AdminShowListItem,
  ScheduleOccurrence,
  SeatBlockReason,
  ShowStatus,
} from '@theatre-buddy/contracts';
import { formatTime } from '../../../lib/format';

/** Pure helpers for the admin show pages (unit tested). */

export const SHOW_STATUS_LABEL: Record<ShowStatus, string> = {
  SCHEDULED: 'Scheduled',
  ON_SALE: 'On sale',
  SALES_CLOSED: 'Sales closed',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

export const BLOCK_REASON_LABEL: Record<SeatBlockReason, string> = {
  HOUSE_SEAT: 'House seat',
  BROKEN: 'Broken seat',
  OTHER: 'Other',
};

/**
 * Rupees typed by an operator ("250", "250.5", "250.50") → paise. Returns null for anything
 * else (negative numbers, more than two decimals, text). Done on strings, never floats.
 */
export function rupeesToPaise(text: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const fraction = (match[2] ?? '').padEnd(2, '0');
  return Number(match[1]) * 100 + Number(fraction);
}

/** Paise → the text shown in a price input ("250" or "250.50"). */
export function paiseToRupees(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, '0')}`;
}

export type PriceDraft = Record<string, string>;

/**
 * Turns the price grid's inputs into category prices. Blank inputs are left out (their
 * categories keep their price); invalid inputs are reported by category id.
 */
export function parsePriceDraft(draft: PriceDraft): {
  prices: { categoryId: string; amountMinor: number }[];
  errors: Record<string, string>;
} {
  const prices: { categoryId: string; amountMinor: number }[] = [];
  const errors: Record<string, string> = {};
  for (const [categoryId, text] of Object.entries(draft)) {
    if (text.trim() === '') continue;
    const amountMinor = rupeesToPaise(text);
    if (amountMinor === null)
      errors[categoryId] = 'Enter an amount in rupees, such as 250 or 199.50';
    else prices.push({ categoryId, amountMinor });
  }
  return { prices, errors };
}

/** Why a scheduled occurrence will not be created, in words. */
export function skipReasonText(occurrence: ScheduleOccurrence, timeZone: string): string | null {
  switch (occurrence.skipReason) {
    case null:
      return null;
    case 'IN_THE_PAST':
      return 'In the past';
    case 'OVERLAPS_REQUEST':
      return 'Overlaps another show in this request';
    case 'HALL_OVERLAP':
      return occurrence.clashesWith
        ? `Clashes with ${occurrence.clashesWith.eventTitle} at ${formatTime(occurrence.clashesWith.startsAt, timeZone)}`
        : 'Clashes with another show in this hall';
  }
}

/** The shows a bulk price edit can apply to: all must be from one theatre. */
export function commonVenue(
  shows: Pick<AdminShowListItem, 'venue'>[],
): { venueId: string } | { error: string } {
  const ids = new Set(shows.map((s) => s.venue.id));
  if (ids.size === 0) return { error: 'Select at least one show.' };
  if (ids.size > 1) {
    return { error: 'Prices can be edited together only for shows of one theatre.' };
  }
  return { venueId: [...ids][0]! };
}

/** Outcome of running one action on several shows, for the summary message. */
export interface BulkOutcome {
  succeeded: number;
  failures: { showId: string; label: string; message: string }[];
}

export function bulkSummary(action: string, outcome: BulkOutcome): string {
  const ok = `${action}: ${outcome.succeeded} ${outcome.succeeded === 1 ? 'show' : 'shows'} done`;
  return outcome.failures.length === 0 ? `${ok}.` : `${ok}, ${outcome.failures.length} failed.`;
}

/** Whether the show's status allows an action (mirrors the API's transitions). */
export const canOpenSales = (status: ShowStatus) =>
  status === 'SCHEDULED' || status === 'SALES_CLOSED';
export const canCloseSales = (status: ShowStatus) => status === 'ON_SALE';
export const canCancel = (status: ShowStatus) =>
  status === 'SCHEDULED' || status === 'ON_SALE' || status === 'SALES_CLOSED';
export const canEditPrices = (status: ShowStatus) => status === 'SCHEDULED' || status === 'ON_SALE';
