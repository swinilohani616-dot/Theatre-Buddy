import { MAX_SEATS_PER_BOOKING, addMoney, type Money } from '@theatre-buddy/contracts';
import type { MapSeat, SeatModel } from './model';

/**
 * Seat selection rules, as pure functions. Selection is local until seats are reserved
 * (Phase 6); the server re-checks everything when a hold is requested.
 */

export type ToggleResult =
  | { ok: true; selected: string[] }
  | { ok: false; reason: 'UNAVAILABLE' | 'LIMIT'; message: string };

export function toggleSeat(
  selected: string[],
  seat: MapSeat,
  limit = MAX_SEATS_PER_BOOKING,
): ToggleResult {
  if (selected.includes(seat.id)) {
    return { ok: true, selected: selected.filter((id) => id !== seat.id) };
  }
  if (seat.state !== 'A') {
    return { ok: false, reason: 'UNAVAILABLE', message: `${seat.label} is not available.` };
  }
  if (selected.length >= limit) {
    return {
      ok: false,
      reason: 'LIMIT',
      message: `You can choose up to ${limit} seats in one booking.`,
    };
  }
  return { ok: true, selected: [...selected, seat.id] };
}

/**
 * Drops seats that stopped being available (someone else took them) after a seat map
 * refresh. Returns the kept ids and the labels of the seats that were lost.
 */
export function pruneUnavailable(
  selected: string[],
  model: SeatModel,
): { selected: string[]; lost: string[] } {
  const kept: string[] = [];
  const lost: string[] = [];
  for (const id of selected) {
    const seat = model.byId.get(id);
    if (seat && seat.state === 'A') kept.push(id);
    else if (seat) lost.push(seat.label);
  }
  return { selected: kept, lost };
}

/**
 * Splits seats into runs of physically adjacent seats: same row, same segment (no aisle
 * between), consecutive positions. One group means the party sits together.
 */
export function adjacentGroups(seats: MapSeat[]): MapSeat[][] {
  const sorted = [...seats].sort(
    (a, b) => a.rowId.localeCompare(b.rowId) || a.indexInRow - b.indexInRow,
  );
  const groups: MapSeat[][] = [];
  for (const seat of sorted) {
    const current = groups[groups.length - 1];
    const previous = current?.[current.length - 1];
    if (
      current &&
      previous &&
      previous.rowId === seat.rowId &&
      previous.segment === seat.segment &&
      previous.indexInRow + 1 === seat.indexInRow
    ) {
      current.push(seat);
    } else {
      groups.push([seat]);
    }
  }
  return groups;
}

/** "F7–F9" for a run, "F7" for a single seat. */
export function groupLabel(group: MapSeat[]): string {
  const first = group[0]!;
  const last = group[group.length - 1]!;
  return group.length === 1 ? first.label : `${first.label}–${last.label}`;
}

export interface SelectionSummary {
  seats: MapSeat[];
  groups: MapSeat[][];
  together: boolean;
  total: Money | null;
  byCategory: { name: string; count: number; price: Money }[];
}

export function summarize(selected: string[], model: SeatModel): SelectionSummary {
  const seats = selected
    .map((id) => model.byId.get(id))
    .filter((s): s is MapSeat => s !== undefined);
  const groups = adjacentGroups(seats);
  let total: Money | null = null;
  const categories = new Map<string, { name: string; count: number; price: Money }>();
  for (const seat of seats) {
    if (!seat.price) continue;
    total = total ? addMoney(total, seat.price) : { ...seat.price };
    const entry = categories.get(seat.categoryId) ?? {
      name: seat.categoryName,
      count: 0,
      price: seat.price,
    };
    entry.count += 1;
    categories.set(seat.categoryId, entry);
  }
  return {
    seats,
    groups,
    together: groups.length === 1,
    total,
    byCategory: [...categories.values()],
  };
}

/**
 * Keyboard navigation target: left/right walk along the row (across aisles), up/down jump
 * to the nearest seat by position in the row in front or behind.
 */
export function neighbour(
  model: SeatModel,
  from: MapSeat,
  direction: 'left' | 'right' | 'up' | 'down',
): MapSeat | undefined {
  const rowIndex = model.rows.findIndex((r) => r.id === from.rowId);
  const row = model.rows[rowIndex];
  if (!row) return undefined;
  if (direction === 'left' || direction === 'right') {
    const position = row.seats.findIndex((s) => s.id === from.id);
    return row.seats[position + (direction === 'left' ? -1 : 1)];
  }
  const target = model.rows[rowIndex + (direction === 'up' ? -1 : 1)];
  if (!target) return undefined;
  return target.seats.reduce((best, seat) =>
    Math.abs(seat.x - from.x) < Math.abs(best.x - from.x) ? seat : best,
  );
}
