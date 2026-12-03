import type { Recommendation } from '@theatre-buddy/contracts';
import { clusterCandidates } from './cluster.js';
import { buildContext } from './context.js';
import { contiguousCandidates, seatsKey } from './contiguous.js';
import { splitCandidates } from './splits.js';
import type { Candidate, GroupRequest, SeatNode } from './types.js';

/** At most this many results may start in the same row block, so options differ (docs/06 §7). */
const MAX_PER_SEGMENT = 2;

/** A recommendation before money formatting: the API adds the currency. */
export type ComputedRecommendation = Omit<Recommendation, 'total'> & { totalMinor: number };

export interface RecommendResult {
  recommendations: ComputedRecommendation[];
  fallbackUsed: boolean;
}

/** Runs of physically adjacent seats, e.g. G9–G13 and H10–H11. */
export function blocksOf(seats: SeatNode[]): SeatNode[][] {
  const sorted = [...seats].sort((a, b) => a.rowOrder - b.rowOrder || a.index - b.index);
  const blocks: SeatNode[][] = [];
  for (const seat of sorted) {
    const block = blocks[blocks.length - 1];
    const last = block?.[block.length - 1];
    if (
      block &&
      last &&
      last.rowKey === seat.rowKey &&
      last.segment === seat.segment &&
      last.index + 1 === seat.index
    ) {
      block.push(seat);
    } else {
      blocks.push([seat]);
    }
  }
  return blocks;
}

/** Plain-language reasons shown on each suggestion (at most three). */
function reasonsFor(candidate: Candidate, priceVaries: boolean): string[] {
  const reasons: string[] = [];
  if (candidate.kind === 'CONTIGUOUS')
    reasons.push(candidate.seats.length > 1 ? 'Side by side' : 'Single seat');
  if (candidate.kind === 'SPLIT') {
    reasons.push(
      candidate.shape === 'STACKED'
        ? 'One row directly behind the other'
        : 'Either side of an aisle',
    );
  }
  if (candidate.kind === 'CLUSTER') reasons.push('Close together, but not side by side');
  if (candidate.features.meanView >= 75) reasons.push('Excellent view');
  else if (candidate.features.meanView >= 60) reasons.push('Good view');
  if (candidate.features.centre >= 0.75) reasons.push('Near the centre');
  if (priceVaries && candidate.features.priceQ >= 0.9) reasons.push('Among the cheapest options');
  return reasons.slice(0, 3);
}

/** Highest score first; ties broken by position so identical input gives identical output. */
function compare(a: Candidate, b: Candidate): number {
  if (b.score !== a.score) return b.score - a.score;
  const [fa, fb] = [a.seats[0]!, b.seats[0]!];
  return (
    fa.rowOrder - fb.rowOrder ||
    fa.index - fb.index ||
    seatsKey(a.seats).localeCompare(seatsKey(b.seats))
  );
}

/**
 * Ranked seat sets for a group (docs/06). Pure and deterministic.
 *   1. side-by-side blocks (always)
 *   2. two-block splits (when allowed and there are too few side-by-side options)
 *   3. nearest clusters (when allowed and nothing else fits)
 * Then de-duplicated, diversified (≤ 2 per row block) and cut to `limit`.
 */
export function recommend(seats: SeatNode[], request: GroupRequest): RecommendResult {
  const context = buildContext(seats, request);
  const contiguous = contiguousCandidates(context, request.limit * 4);

  let candidates: Candidate[] = [...contiguous];
  if (request.allowSplit && request.groupSize >= 2 && contiguous.length < request.limit) {
    candidates.push(...splitCandidates(context));
  }
  if (request.allowSplit && candidates.length === 0) {
    candidates.push(...clusterCandidates(context));
  }

  // De-duplicate identical seat sets, keeping the best-scored version.
  candidates.sort(compare);
  const seen = new Set<string>();
  candidates = candidates.filter((c) => {
    const key = seatsKey(c.seats);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Diversity: prefer options from different row blocks; fill up if there are too few.
  const perSegment = new Map<string, number>();
  const chosen: Candidate[] = [];
  const skipped: Candidate[] = [];
  for (const c of candidates) {
    const first = c.seats[0]!;
    const segmentKey = `${first.rowKey}|${first.segment}`;
    const count = perSegment.get(segmentKey) ?? 0;
    if (count < MAX_PER_SEGMENT) {
      chosen.push(c);
      perSegment.set(segmentKey, count + 1);
    } else {
      skipped.push(c);
    }
    if (chosen.length === request.limit) break;
  }
  for (const c of skipped) {
    if (chosen.length >= request.limit) break;
    chosen.push(c);
  }
  chosen.sort(compare);

  const priceVaries = context.maxTotal > context.minTotal;
  return {
    fallbackUsed: contiguous.length === 0 && chosen.length > 0,
    recommendations: chosen.map((c, i) => {
      const ordered = [...c.seats].sort((a, b) => a.rowOrder - b.rowOrder || a.index - b.index);
      return {
        rank: i + 1,
        score: Math.round(c.score * 1000) / 1000,
        kind: c.kind,
        seatIds: ordered.map((s) => s.id),
        labels: ordered.map((s) => s.label),
        blocks: blocksOf(ordered).map((block) => ({
          rowLabel: block[0]!.rowLabel,
          fromLabel: block[0]!.label,
          toLabel: block[block.length - 1]!.label,
        })),
        totalMinor: ordered.reduce((sum, s) => sum + s.priceMinor!, 0),
        reasons: reasonsFor(c, priceVaries),
      };
    }),
  };
}
