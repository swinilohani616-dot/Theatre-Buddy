# 06 — Intelligent Group Seating Algorithm

Lives in `packages/group-seating` as a **pure, deterministic function** with no I/O. The API module (`apps/api/src/modules/group-seating`) loads the layout and current seat states, calls it, and returns the results. The same package can run in the browser for instant "what-if" feedback, but server results are the ones shown.

## 1. Problem statement

Given a show's seats and their current states, and a request for `k` seats (1 ≤ k ≤ 10), return the top `N` seat sets ranked by quality, where quality balances:

1. **Togetherness:** contiguous seats in one row first; near-together splits only as a fallback.
2. **View quality:** precomputed `view_score` per seat (doc 05 §7).
3. **Price fit:** respect a budget; prefer cheaper or better depending on preference.
4. **Category consistency:** avoid mixing categories in one group.
5. **Venue health:** avoid leaving single unsellable gaps ("orphan seats").
6. **Hard constraints:** availability, category filter, max price, accessibility needs.

The result is a **recommendation only**. It does not hold seats. Availability can change between recommendation and hold; the hold endpoint is the authority (doc 07).

## 2. Data model the algorithm receives

```ts
interface SeatNode {
  id: string;
  rowKey: string; // section + row, e.g. "MAIN:G"
  rowOrder: number; // front-to-back order of the row
  segment: number; // contiguous block id (changes across an aisle)
  index: number; // seat_index_in_row (left → right facing the screen)
  x: number;
  z: number; // metres (doc 05 coordinate system)
  categoryId: string;
  priceMinor: number; // show price for this category
  viewScore: number; // 0..100
  type: SeatType; // STANDARD, WHEELCHAIR_SPACE, COMPANION, LOVESEAT_*, ...
  available: boolean; // derived from show_seats with the expiry rule
}
```

**Adjacency definition:** seats `a` and `b` are adjacent if they are in the same row, same segment, and `b.index = a.index + 1`. Aisles therefore break adjacency by construction (different `segment`). Loveseat halves must be taken together (constraint in §4).

Preprocessing groups seats into **row segments**, each an array sorted by `index`. This is `O(S log S)` once per layout and cached by `layoutId` (layouts are immutable), so per-request cost is `O(S)`.

## 3. Algorithm overview

```
Phase 1  Contiguous windows       (always)                           O(S log N)
Phase 2  Two-block splits         (if allowSplit and Phase 1 < N)    O(Σ R_r · R_{r+1} · k)  ≈ O(S · k) in practice
Phase 3  Nearest cluster greedy   (if allowSplit and still nothing)  O(T · S log S), T ≤ 10 seeds
Rank, de-duplicate, return top N
```

`S` = seats in the show (typically 150–600, at most ~3,000 for large auditoriums), `N` = results requested (≤ 10), `k` = group size, `R_r` = number of free runs in row `r`.

## 4. Phase 1: contiguous window scan

For every row segment:

1. Walk the segment once to find **maximal runs** of available seats (`O(L)` for a segment of length `L`).
2. For each run of length `r ≥ k`, slide a window of size `k` across it: `r − k + 1` windows.
3. Score each window in **O(1)** using prefix sums over the segment (sum of view scores, sum of prices, count of category changes, count of wheelchair spaces).
4. Reject windows that violate hard constraints (O(1) with prefix sums).
5. Push into a **min-heap of size N**; keep only the best N.

```ts
function contiguousCandidates(segments: Segment[], req: Request, N: number): Candidate[] {
  const heap = new MinHeap<Candidate>(N, byScore);
  for (const seg of segments) {
    const P = prefixSums(seg); // view, price, catChanges, wheelchair, loveseatBreaks
    for (const run of freeRuns(seg)) {
      // maximal [start, end] of available seats
      if (run.length < req.k) continue;
      for (let s = run.start; s + req.k - 1 <= run.end; s++) {
        const e = s + req.k - 1;
        if (!satisfiesHard(P, s, e, req)) continue; // category, max price, accessibility, loveseat pairs
        const score = scoreWindow(P, s, e, run, req);
        heap.pushIfBetter({ kind: 'CONTIGUOUS', blocks: [{ seg, s, e }], score });
      }
    }
  }
  return heap.sortedDesc();
}
```

### Hard constraints (all O(1) per window)

| Constraint         | Check                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| Category filter    | `catOutsideFilter[e] − catOutsideFilter[s−1] = 0`                                               |
| Max price per seat | `maxPriceInWindow ≤ budget` (precomputed via a monotonic deque per segment, amortised O(1))     |
| Wheelchair spaces  | `wheelchair[e] − wheelchair[s−1] ≥ req.wheelchairSpaces`, and a companion seat adjacent to each |
| Loveseats          | Window must not cut a `LOVESEAT_LEFT`/`LOVESEAT_RIGHT` pair (check the two boundaries only)     |

### Scoring a window (0..1)

```
viewQ      = 0.7 · mean(viewScore) / 100 + 0.3 · min(viewScore) / 100      // nobody gets a terrible seat
priceQ     = 1 − (total − minTotalK) / (maxTotalK − minTotalK)              // normalised across the show
uniformQ   = catChanges(s, e) == 0 ? 1 : 0.6
orphanPen  = (leftGap == 1 ? 0.5 : 0) + (rightGap == 1 ? 0.5 : 0)          // gaps inside the run that become unsellable singles
centreQ    = 1 − |x_centre(window)| / (hallWidth / 2)

score = w_view·viewQ + w_price·priceQ + w_uniform·uniformQ + w_centre·centreQ − w_orphan·orphanPen
```

`minTotalK`/`maxTotalK` are the cheapest/most expensive possible totals for `k` seats in this show (computed once). `leftGap = s − run.start`, `rightGap = run.end − e`.

**Weights by preference** (configurable per venue):

| Preference           | w_view | w_price | w_uniform | w_centre | w_orphan |
| -------------------- | ------ | ------- | --------- | -------- | -------- |
| `BEST_VIEW`          | 0.55   | 0.10    | 0.10      | 0.10     | 0.15     |
| `BALANCED` (default) | 0.35   | 0.30    | 0.10      | 0.10     | 0.15     |
| `LOWEST_PRICE`       | 0.15   | 0.60    | 0.05      | 0.05     | 0.15     |

The orphan penalty is soft by default (it lowers ranking). A venue can make it a hard rule for manual selection too (`ORPHAN_SEAT_RULE`), but this is off by default because it frustrates users in nearly full shows.

### Complexity

- Free-run discovery: `O(S)` total.
- Windows: at most `Σ (r − k + 1) ≤ S`; each scored in O(1), heap push `O(log N)`.
- **Phase 1 total: `O(S log N)` time, `O(S)` space.** With `S = 600, N = 5` this is a few thousand operations, well under 1 ms.

## 5. Phase 2: two-block splits

Runs only if `allowSplit` is true and Phase 1 found fewer than `N` results (or none). It is common in busy shows: no 6 contiguous seats, but 3 + 3 directly behind each other.

Split shapes considered (k = a + b, with `a ≥ b ≥ 1`, and `b ≥ 2` when `k ≥ 4` so nobody sits alone):

| Shape            | Definition                                                                                                         | Togetherness quality                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| **Stacked**      | Block A in row `r`, block B in row `r+1` (same section), horizontal overlap of x-ranges ≥ 50% of the smaller block | High: people can talk over the seat back |
| **Across aisle** | Block A ending at the right end of segment `s`, block B starting at the left end of segment `s+1`, same row        | Medium-high                              |
| **Nearby rows**  | Rows `r` and `r+2` with overlap                                                                                    | Medium (only if nothing above exists)    |

For each pair of adjacent rows, for each pair of free runs `(run1 in r, run2 in r+1)` whose x-ranges overlap, and for each split `(a, b)`, place both blocks **centred on the midpoint of the overlap** (clamped into each run). This is O(1) per (run pair, split), and checks the same hard constraints with prefix sums.

```
splitScore = 0.85 · avg(windowScore(A), windowScore(B)) · shapeFactor − overlapPenalty
shapeFactor: stacked 1.0, across-aisle 0.95, nearby-rows 0.8
```

The 0.85 multiplier guarantees that a good contiguous option always outranks a comparable split.

**Complexity:** `O( Σ_r R_r · R_{r+1} · ⌊k/2⌋ )`. Since overlapping run pairs between two rows are at most `R_r + R_{r+1}` (sweep over runs sorted by x, like merging intervals), this is **`O(R · k)` ≈ `O(S · k)`** in practice, i.e. ≤ 6,000 operations for 600 seats and k = 10.

## 6. Phase 3: nearest-cluster fallback

If still nothing (fragmented, nearly sold-out show) and `allowSplit` is true:

1. Choose up to `T = 10` seed seats: the best available seats by `viewScore`, spread across rows.
2. From each seed, greedily add the nearest available seat by **physical distance** (Euclidean on x, z with a row-change cost) until `k` seats are chosen, using a priority queue.
3. Score the cluster by `viewQ`, `priceQ` and its **spread** (max pairwise distance). Mark it `kind: "CLUSTER"`.

**Complexity:** `O(T · S log S)`. Bounded and fast because `T` is small. Results are clearly labelled in the UI as "Seats close together (not side by side)".

## 7. Ranking, de-duplication and output

1. Merge candidates from all phases; drop exact duplicates (same seat set).
2. Diversity: at most 2 results from the same row segment in the top 5, so the user sees genuine alternatives (front/back, left/right).
3. Sort by score; stable tie-break on `(rowOrder, startIndex)` → **deterministic** results for identical inputs (important for tests and caching).
4. Attach human-readable `reasons` (e.g. "Ideal distance", "Centre of row", "Same category", "Split across aisle").

## 8. Performance and caching

| Item                                                      | Approach                                                                                        |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Static seat graph (segments, prefix of static attributes) | Built once per `layoutId`, cached in memory (LRU) and in Redis                                  |
| Dynamic state                                             | Read from `show_seats` (one indexed query, `O(S)` rows)                                         |
| Result cache                                              | Key `(showId, availabilityVersion, requestHash)`, TTL 5 s. A version bump naturally invalidates |
| Latency target                                            | p95 < 30 ms end to end (dominated by the DB read)                                               |

## 9. From recommendation to hold

The client calls `POST /shows/{id}/holds` with the chosen `seatIds`. If it fails with `409 SEAT_UNAVAILABLE`, the client automatically re-requests recommendations (the response carries the new `availabilityVersion`) and offers the next option. An optional server-side "hold best available" mode can try the top 3 candidates in sequence inside the hold use case, which removes the round trip under heavy contention (each attempt is a short transaction; doc 07).

## 10. Testing

| Test type                   | What it proves                                                                                                                                                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit fixtures               | Known small halls with known answers (e.g. 4 people, row with gap pattern `__X____X_`)                                                                                                                                 |
| Property-based (fast-check) | For random layouts and states: every returned seat is available; CONTIGUOUS sets are truly adjacent; no seat repeats; results sorted by score; hard constraints never violated; determinism (same input → same output) |
| Complexity guard            | Benchmark on a synthetic 3,000-seat hall: p99 < 10 ms in CI                                                                                                                                                            |
| Golden UX cases             | Product-reviewed snapshots for typical halls to catch regressions in ranking feel                                                                                                                                      |

## 11. Implementation notes (Phase 4)

`packages/group-seating` implements §3–§7 as designed. Refinements found during implementation and testing:

| Topic              | As built                                                                                                                                                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Window minimum     | Monotonic deque with a head pointer (no `Array.shift()`, which is O(n)), so the scan stays O(S log N)                                                                                                                                                                                                |
| Adjacency          | Seats are adjacent only in the same row and segment with consecutive positions, so unsellable seats (absent from inventory) break runs just like aisles                                                                                                                                              |
| Wheelchair spaces  | Not offered to groups that did not ask for one. A group gets **exactly** the number it asked for, never more: testing on real data showed one wheelchair user being given both spaces in a row                                                                                                       |
| Clusters           | Seeded from wheelchair spaces when the group needs one; otherwise from the best views. A cluster wider than 4 m (sociable distance: metres plus 0.5 per row change) is discarded, so "close together" is always true. Real data had produced a front-row wheelchair space paired with back-row seats |
| Ranking guarantees | Splits are scaled by 0.85 and clusters by 0.6, so a comparable side-by-side option always ranks first; ties are broken by position for deterministic output                                                                                                                                          |
| Measured speed     | 3,000-seat hall: 0.7 ms (2 people), 4.0 ms (6), 4.9 ms (10). The API responds in about 4 ms end to end                                                                                                                                                                                               |
| Caching            | Not added: computing is cheaper than a cache lookup at these timings                                                                                                                                                                                                                                 |
