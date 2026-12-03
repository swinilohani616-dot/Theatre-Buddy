import type { GroupPreference } from '@theatre-buddy/contracts';
import type { GroupRequest, Run, SeatNode } from './types.js';

/**
 * Scoring weights by preference (docs/06 §4). The orphan weight penalises leaving a
 * single unsellable seat between the group and a taken seat or the end of a block.
 */
export const WEIGHTS: Record<
  GroupPreference,
  { view: number; price: number; uniform: number; centre: number; orphan: number }
> = {
  BEST_VIEW: { view: 0.55, price: 0.1, uniform: 0.1, centre: 0.1, orphan: 0.15 },
  BALANCED: { view: 0.35, price: 0.3, uniform: 0.1, centre: 0.1, orphan: 0.15 },
  LOWEST_PRICE: { view: 0.15, price: 0.6, uniform: 0.05, centre: 0.05, orphan: 0.15 },
};

/** Hard constraints (docs/06 §4): a seat the group may be given at all. */
export function isEligible(seat: SeatNode, request: GroupRequest): boolean {
  if (!seat.available || seat.priceMinor === null) return false;
  if (request.categoryIds?.length && !request.categoryIds.includes(seat.categoryId)) return false;
  if (request.maxPricePerSeatMinor !== undefined && seat.priceMinor > request.maxPricePerSeatMinor)
    return false;
  // Wheelchair spaces are kept for groups who need them (and each group gets exactly as
  // many as it asked for; see the contiguous, split and cluster phases).
  if (seat.type === 'WHEELCHAIR_SPACE' && request.wheelchairSpaces === 0) return false;
  return true;
}

/**
 * Everything computed once per request: rows grouped into segments, eligible runs, and
 * the normalisation constants for price and centrality. O(S log S) for the sort.
 */
export interface SearchContext {
  request: GroupRequest;
  weights: (typeof WEIGHTS)[GroupPreference];
  /** Runs per row, ordered left to right, keyed by rowKey. */
  runsByRow: Map<string, Run[]>;
  /** Rows front to back: rowKey, sectionKey, rowOrder. */
  rows: { rowKey: string; sectionKey: string; rowOrder: number }[];
  /** Every run, for the contiguous scan. */
  runs: Run[];
  eligible: SeatNode[];
  /** Cheapest and most expensive possible totals for the group size. */
  minTotal: number;
  maxTotal: number;
  /** Half the width occupied by seats, for the centrality score. */
  halfWidth: number;
  /** Every physical seat position ("rowKey|segment|index"), eligible or not: O(1) neighbour checks. */
  positions: Set<string>;
}

export const positionKey = (seat: Pick<SeatNode, 'rowKey' | 'segment' | 'index'>, offset = 0) =>
  `${seat.rowKey}|${seat.segment}|${seat.index + offset}`;

export function buildContext(seats: SeatNode[], request: GroupRequest): SearchContext {
  const eligible = seats.filter((s) => isEligible(s, request));
  const sorted = [...seats].sort((a, b) => a.rowOrder - b.rowOrder || a.index - b.index);

  const runsByRow = new Map<string, Run[]>();
  const rows = new Map<string, { rowKey: string; sectionKey: string; rowOrder: number }>();
  let current: Run | null = null;
  let previous: SeatNode | null = null;
  for (const seat of sorted) {
    rows.set(seat.rowKey, {
      rowKey: seat.rowKey,
      sectionKey: seat.sectionKey,
      rowOrder: seat.rowOrder,
    });
    const adjacent =
      previous !== null &&
      previous.rowKey === seat.rowKey &&
      previous.segment === seat.segment &&
      previous.index + 1 === seat.index;
    if (isEligible(seat, request)) {
      if (!current || !adjacent || !isEligible(previous!, request)) {
        current = { seats: [] };
        const list = runsByRow.get(seat.rowKey) ?? [];
        list.push(current);
        runsByRow.set(seat.rowKey, list);
      }
      current.seats.push(seat);
    } else {
      current = null;
    }
    previous = seat;
  }

  const k = request.groupSize;
  const prices = eligible.map((s) => s.priceMinor!).sort((a, b) => a - b);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  return {
    request,
    weights: WEIGHTS[request.preference],
    runsByRow,
    rows: [...rows.values()].sort((a, b) => a.rowOrder - b.rowOrder),
    runs: [...runsByRow.values()].flat(),
    eligible,
    minTotal: sum(prices.slice(0, k)),
    maxTotal: sum(prices.slice(-k)),
    halfWidth: Math.max(0.5, ...seats.map((s) => Math.abs(s.x))),
    positions: new Set(seats.map((s) => positionKey(s))),
  };
}

/** 1 = cheapest possible total for this group, 0 = most expensive. */
export function priceQuality(context: SearchContext, total: number): number {
  const range = context.maxTotal - context.minTotal;
  return range <= 0 ? 1 : Math.min(1, Math.max(0, 1 - (total - context.minTotal) / range));
}

/** 1 = centred on the hall axis, 0 = at the widest seat. */
export function centrality(context: SearchContext, seats: SeatNode[]): number {
  const centreX = seats.reduce((sum, s) => sum + s.x, 0) / seats.length;
  return Math.max(0, 1 - Math.abs(centreX) / context.halfWidth);
}
