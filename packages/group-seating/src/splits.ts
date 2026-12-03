import { prefixOf, scoreBlock, type RunPrefix } from './contiguous.js';
import { positionKey, type SearchContext } from './context.js';
import type { Candidate, Run, SeatNode } from './types.js';

/**
 * A split always ranks below a comparable side-by-side block (docs/06 §5): 0.85 × the
 * average block score × a shape factor.
 */
const SPLIT_FACTOR = 0.85;
const SHAPE = { STACKED: 1.0, ACROSS_AISLE: 0.95 } as const;

/** Ways to divide k people into two blocks: larger first; nobody sits alone when k ≥ 4. */
export function splitSizes(k: number): [number, number][] {
  const sizes: [number, number][] = [];
  for (let a = Math.ceil(k / 2); a < k; a++) {
    const b = k - a;
    if (k >= 4 && b < 2) continue;
    sizes.push([a, b]);
  }
  return sizes;
}

const xs = (run: Run) => [run.seats[0]!.x, run.seats[run.seats.length - 1]!.x];

/** Start index of an m-seat block inside `run`, centred as close to x = target as possible. */
function placeAround(run: Run, m: number, target: number): number {
  let nearest = 0;
  for (let i = 1; i < run.seats.length; i++) {
    if (Math.abs(run.seats[i]!.x - target) < Math.abs(run.seats[nearest]!.x - target)) nearest = i;
  }
  return Math.min(run.seats.length - m, Math.max(0, nearest - Math.floor((m - 1) / 2)));
}

function wheelchairCount(seats: SeatNode[]): number {
  return seats.filter((s) => s.type === 'WHEELCHAIR_SPACE').length;
}

function candidate(
  context: SearchContext,
  shape: 'STACKED' | 'ACROSS_AISLE',
  blocks: { run: Run; prefix: RunPrefix; s: number; e: number }[],
  alignment = 1,
): Candidate | null {
  const seats = blocks.flatMap((b) => b.run.seats.slice(b.s, b.e + 1));
  // Exactly the requested number: spare wheelchair spaces stay free for others.
  if (wheelchairCount(seats) !== context.request.wheelchairSpaces) return null;
  const scored = blocks.map((b) => scoreBlock(context, b.run, b.prefix, b.s, b.e));
  const average = scored.reduce((sum, x) => sum + x.score, 0) / scored.length;
  const k = seats.length;
  return {
    kind: 'SPLIT',
    shape,
    seats,
    // Blocks that line up one behind the other are easier to talk across.
    score: SPLIT_FACTOR * average * SHAPE[shape] * (0.8 + 0.2 * alignment),
    features: {
      meanView: seats.reduce((sum, s) => sum + s.viewScore, 0) / k,
      centre: scored.reduce((sum, x) => sum + x.features.centre, 0) / scored.length,
      priceQ: scored.reduce((sum, x) => sum + x.features.priceQ, 0) / scored.length,
    },
  };
}

/**
 * Phase 2 (docs/06 §5): two blocks of a and b seats.
 *   STACKED: block A in one row, block B in the row directly behind (same section), both
 *            centred on the overlap of their runs.
 *   ACROSS_AISLE: A ends at the aisle on one side, B starts at the aisle on the other.
 * Each (run pair, split) is O(1) apart from placement; overlapping run pairs between two
 * rows are found by sweeping runs sorted by x, so the total is about O(R · k).
 */
export function splitCandidates(context: SearchContext): Candidate[] {
  const k = context.request.groupSize;
  if (k < 2) return [];
  const sizes = splitSizes(k);
  const results: Candidate[] = [];
  const prefixes = new Map<Run, RunPrefix>(context.runs.map((run) => [run, prefixOf(run)]));

  // One row behind the other.
  for (let i = 0; i + 1 < context.rows.length; i++) {
    const front = context.rows[i]!;
    const back = context.rows[i + 1]!;
    if (front.sectionKey !== back.sectionKey) continue;
    const frontRuns = context.runsByRow.get(front.rowKey) ?? [];
    const backRuns = context.runsByRow.get(back.rowKey) ?? [];
    for (const r1 of frontRuns) {
      const [a1, b1] = xs(r1);
      for (const r2 of backRuns) {
        const [a2, b2] = xs(r2);
        const overlapStart = Math.max(a1!, a2!);
        const overlapEnd = Math.min(b1!, b2!);
        if (overlapEnd < overlapStart) continue;
        const middle = (overlapStart + overlapEnd) / 2;
        for (const [a, b] of sizes) {
          for (const [m1, m2] of a === b
            ? [[a, b]]
            : [
                [a, b],
                [b, a],
              ]) {
            if (r1.seats.length < m1! || r2.seats.length < m2!) continue;
            const s1 = placeAround(r1, m1!, middle);
            const s2 = placeAround(r2, m2!, middle);
            const blockA = r1.seats.slice(s1, s1 + m1!);
            const blockB = r2.seats.slice(s2, s2 + m2!);
            const lo = Math.max(blockA[0]!.x, blockB[0]!.x);
            const hi = Math.min(blockA[blockA.length - 1]!.x, blockB[blockB.length - 1]!.x);
            const narrow = Math.min(
              blockA[blockA.length - 1]!.x - blockA[0]!.x,
              blockB[blockB.length - 1]!.x - blockB[0]!.x,
            );
            const alignment =
              narrow <= 0 ? (hi >= lo - 0.6 ? 1 : 0) : Math.max(0, Math.min(1, (hi - lo) / narrow));
            const found = candidate(
              context,
              'STACKED',
              [
                { run: r1, prefix: prefixes.get(r1)!, s: s1, e: s1 + m1! - 1 },
                { run: r2, prefix: prefixes.get(r2)!, s: s2, e: s2 + m2! - 1 },
              ],
              alignment,
            );
            if (found) results.push(found);
          }
        }
      }
    }
  }

  // Either side of an aisle in the same row.
  for (const runs of context.runsByRow.values()) {
    for (let i = 0; i + 1 < runs.length; i++) {
      const left = runs[i]!;
      const right = runs[i + 1]!;
      const lastLeft = left.seats[left.seats.length - 1]!;
      const firstRight = right.seats[0]!;
      // Only directly across one aisle: the left run reaches the aisle, the right run starts at it.
      if (firstRight.segment !== lastLeft.segment + 1) continue;
      if (!isSegmentEnd(context, lastLeft) || !isSegmentStart(context, firstRight)) continue;
      for (const [a, b] of sizes) {
        for (const [mLeft, mRight] of a === b
          ? [[a, b]]
          : [
              [a, b],
              [b, a],
            ]) {
          if (left.seats.length < mLeft! || right.seats.length < mRight!) continue;
          const found = candidate(context, 'ACROSS_AISLE', [
            {
              run: left,
              prefix: prefixes.get(left)!,
              s: left.seats.length - mLeft!,
              e: left.seats.length - 1,
            },
            { run: right, prefix: prefixes.get(right)!, s: 0, e: mRight! - 1 },
          ]);
          if (found) results.push(found);
        }
      }
    }
  }
  return results;
}

/** No seat of the same row and segment exists directly to the right: the run reaches the aisle. */
function isSegmentEnd(context: SearchContext, seat: SeatNode): boolean {
  return !context.positions.has(positionKey(seat, 1));
}

function isSegmentStart(context: SearchContext, seat: SeatNode): boolean {
  return !context.positions.has(positionKey(seat, -1));
}
