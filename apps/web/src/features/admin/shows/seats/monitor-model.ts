import type { AdminShowDetail, OccupiedSeat, ShowDetail } from '@theatre-buddy/contracts';
import type { MapSeat } from '../../../seat-map/model';

/** Pure helpers for the live seat monitor (unit tested). */

/**
 * Category "prices" for the customer seat-map model. Every category gets one (its real price,
 * or zero when unpriced), so a seat is drawn unavailable only when it is blocked, unsellable or
 * missing from the inventory, never merely because the show is not priced yet.
 */
export function monitorPrices(show: AdminShowDetail): ShowDetail['prices'] {
  const amounts = new Map(show.prices.map((p) => [p.categoryId, p.amountMinor]));
  return show.categories.map((c) => ({
    ...c,
    price: { amountMinor: amounts.get(c.id) ?? 0, currency: show.currency },
  }));
}

/** What the side panel says about a seat. */
export type SeatInspection =
  | { kind: 'available'; seat: MapSeat }
  | { kind: 'unsellable'; seat: MapSeat }
  | { kind: 'occupied'; seat: MapSeat; detail: OccupiedSeat }
  /** The map changed and the occupancy list has not caught up yet. */
  | { kind: 'loading'; seat: MapSeat };

export function inspectSeat(
  seat: MapSeat,
  inInventory: boolean,
  occupied: ReadonlyMap<string, OccupiedSeat>,
): SeatInspection {
  if (!inInventory) return { kind: 'unsellable', seat };
  if (seat.state === 'A') return { kind: 'available', seat };
  const detail = occupied.get(seat.id);
  return detail ? { kind: 'occupied', seat, detail } : { kind: 'loading', seat };
}

/** Which of the selected seats can be blocked (available) or unblocked (blocked). */
export function blockableSplit(
  selected: readonly string[],
  stateOf: (seatId: string) => string | undefined,
): { blockable: string[]; unblockable: string[]; other: string[] } {
  const result = { blockable: [] as string[], unblockable: [] as string[], other: [] as string[] };
  for (const id of selected) {
    const state = stateOf(id);
    if (state === 'A') result.blockable.push(id);
    else if (state === 'X') result.unblockable.push(id);
    else result.other.push(id);
  }
  return result;
}
