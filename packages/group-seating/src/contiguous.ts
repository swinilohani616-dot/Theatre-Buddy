import { centrality, priceQuality, type SearchContext } from './context.js';
import type { Candidate, Run, SeatNode } from './types.js';

/** Bounded "best N" buffer: a binary min-heap on score. push is O(log N). */
export class TopN<T extends { score: number }> {
  private readonly items: T[] = [];
  constructor(private readonly capacity: number) {}

  push(item: T): void {
    if (this.items.length < this.capacity) {
      this.items.push(item);
      this.siftUp(this.items.length - 1);
    } else if (item.score > this.items[0]!.score) {
      this.items[0] = item;
      this.siftDown(0);
    }
  }

  /** Highest score first. */
  sorted(): T[] {
    return [...this.items].sort((a, b) => b.score - a.score);
  }

  private siftUp(i: number): void {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent]!.score <= this.items[i]!.score) return;
      [this.items[parent], this.items[i]] = [this.items[i]!, this.items[parent]!];
      i = parent;
    }
  }

  private siftDown(i: number): void {
    const n = this.items.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let smallest = i;
      if (l < n && this.items[l]!.score < this.items[smallest]!.score) smallest = l;
      if (r < n && this.items[r]!.score < this.items[smallest]!.score) smallest = r;
      if (smallest === i) return;
      [this.items[smallest], this.items[i]] = [this.items[i]!, this.items[smallest]!];
      i = smallest;
    }
  }
}

/** Prefix sums over a run, so any window's totals cost O(1) (docs/06 §4). */
export interface RunPrefix {
  view: number[];
  price: number[];
  wheelchair: number[];
  /** catChange[i] = number of category changes among seats 1..i. */
  catChange: number[];
}

export function prefixOf(run: Run): RunPrefix {
  const view = [0];
  const price = [0];
  const wheelchair = [0];
  const catChange = [0];
  run.seats.forEach((seat, i) => {
    view.push(view[i]! + seat.viewScore);
    price.push(price[i]! + seat.priceMinor!);
    wheelchair.push(wheelchair[i]! + (seat.type === 'WHEELCHAIR_SPACE' ? 1 : 0));
    catChange.push(
      catChange[i]! + (i > 0 && seat.categoryId !== run.seats[i - 1]!.categoryId ? 1 : 0),
    );
  });
  return { view, price, wheelchair, catChange };
}

/**
 * Scores seats [s, e] of a run (docs/06 §4):
 *   view    = 0.7 · mean + 0.3 · min view score  (nobody gets a terrible seat)
 *   price   = position between cheapest and dearest possible total
 *   uniform = 1 if one category, else 0.6
 *   centre  = closeness to the hall axis
 *   orphan  = 0.5 for each side that leaves exactly one free seat stranded
 * The result is normalised to 0–1.
 */
export function scoreWindow(
  context: SearchContext,
  run: Run,
  prefix: RunPrefix,
  s: number,
  e: number,
  minView: number,
): { score: number; features: Candidate['features'] } {
  const k = e - s + 1;
  const meanView = (prefix.view[e + 1]! - prefix.view[s]!) / k;
  const viewQ = (0.7 * meanView + 0.3 * minView) / 100;
  const total = prefix.price[e + 1]! - prefix.price[s]!;
  const priceQ = priceQuality(context, total);
  const uniform = prefix.catChange[e + 1]! - prefix.catChange[s + 1]! === 0 ? 1 : 0.6;
  const seats = run.seats.slice(s, e + 1);
  const centre = centrality(context, seats);
  const leftGap = s;
  const rightGap = run.seats.length - 1 - e;
  const orphan = (leftGap === 1 ? 0.5 : 0) + (rightGap === 1 ? 0.5 : 0);

  const w = context.weights;
  const raw =
    w.view * viewQ + w.price * priceQ + w.uniform * uniform + w.centre * centre - w.orphan * orphan;
  const max = w.view + w.price + w.uniform + w.centre;
  return { score: Math.min(1, Math.max(0, raw / max)), features: { meanView, centre, priceQ } };
}

/**
 * Phase 1: slide a window of k seats along every run of eligible adjacent seats.
 * Window minimums use a monotonic deque (amortised O(1)), totals use prefix sums (O(1)),
 * and the best candidates are kept in a bounded heap, O(log N) per push.
 * Total: O(S log N) for S seats.
 */
export function contiguousCandidates(context: SearchContext, capacity: number): Candidate[] {
  const k = context.request.groupSize;
  const top = new TopN<Candidate>(capacity);

  for (const run of context.runs) {
    if (run.seats.length < k) continue;
    const prefix = prefixOf(run);
    // Monotonic deque of indexes with increasing view scores; `head` replaces shift(),
    // which would be O(n), keeping each push/expire amortised O(1).
    const deque: number[] = [];
    let head = 0;
    for (let e = 0; e < run.seats.length; e++) {
      while (
        deque.length > head &&
        run.seats[deque[deque.length - 1]!]!.viewScore >= run.seats[e]!.viewScore
      )
        deque.pop();
      deque.push(e);
      const s = e - k + 1;
      if (s < 0) continue;
      while (deque[head]! < s) head += 1;

      // Exactly as many wheelchair spaces as wheelchair users: extra spaces stay free for others.
      if (prefix.wheelchair[e + 1]! - prefix.wheelchair[s]! !== context.request.wheelchairSpaces)
        continue;
      const minView = run.seats[deque[head]!]!.viewScore;
      const { score, features } = scoreWindow(context, run, prefix, s, e, minView);
      top.push({ kind: 'CONTIGUOUS', seats: run.seats.slice(s, e + 1), score, features });
    }
  }
  return top.sorted();
}

/** Score of an arbitrary block that lies inside one run (used by splits). */
export function scoreBlock(
  context: SearchContext,
  run: Run,
  prefix: RunPrefix,
  s: number,
  e: number,
): ReturnType<typeof scoreWindow> {
  let minView = Infinity;
  for (let i = s; i <= e; i++) minView = Math.min(minView, run.seats[i]!.viewScore);
  return scoreWindow(context, run, prefix, s, e, minView);
}

export function seatsKey(seats: SeatNode[]): string {
  return seats
    .map((s) => s.id)
    .sort()
    .join(',');
}
