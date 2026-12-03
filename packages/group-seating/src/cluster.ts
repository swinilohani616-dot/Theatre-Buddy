import { centrality, priceQuality, type SearchContext } from './context.js';
import type { Candidate, SeatNode } from './types.js';

const SEEDS = 10;
/** Moving to another row is less sociable than moving along one. */
const ROW_CHANGE_COST_M = 0.5;
const CLUSTER_FACTOR = 0.6;
/**
 * A cluster is only offered if every member is within this distance (in the sociable
 * metric above) of every other, so "close together" is always true: about two rows
 * apart, or a few seats along. Anything wider is not a group seating option.
 */
export const MAX_CLUSTER_SPREAD_M = 4;

function distance(a: SeatNode, b: SeatNode): number {
  return Math.hypot(a.x - b.x, a.z - b.z) + ROW_CHANGE_COST_M * Math.abs(a.rowOrder - b.rowOrder);
}

/**
 * Phase 3 (docs/06 §6), for fragmented, nearly full shows: from each of up to 10 seeds,
 * take the k nearest eligible seats. Seeds are the best remaining views, or, when the
 * group needs wheelchair spaces, the wheelchair spaces themselves, so the group forms
 * around them. Clusters wider than MAX_CLUSTER_SPREAD_M are discarded. Scored on view,
 * price and spread, then scaled down so it ranks below any side-by-side or split option.
 * O(T · S log S) for T seeds.
 */
export function clusterCandidates(context: SearchContext): Candidate[] {
  const { groupSize: k, wheelchairSpaces } = context.request;
  if (context.eligible.length < k) return [];

  const seedPool =
    wheelchairSpaces > 0
      ? context.eligible.filter((s) => s.type === 'WHEELCHAIR_SPACE')
      : context.eligible;
  const seeds = [...seedPool]
    .sort((a, b) => b.viewScore - a.viewScore || a.label.localeCompare(b.label))
    .slice(0, SEEDS);

  const results: Candidate[] = [];
  for (const seed of seeds) {
    const byDistance = [...context.eligible].sort(
      (a, b) => distance(seed, a) - distance(seed, b) || a.label.localeCompare(b.label),
    );
    // Exactly the requested wheelchair spaces (nearest ones), then the nearest other seats.
    const wheelchairs = byDistance
      .filter((s) => s.type === 'WHEELCHAIR_SPACE')
      .slice(0, wheelchairSpaces);
    if (wheelchairs.length < wheelchairSpaces) continue;
    const others = byDistance
      .filter((s) => s.type !== 'WHEELCHAIR_SPACE')
      .slice(0, k - wheelchairs.length);
    const seats = [...wheelchairs, ...others];
    if (seats.length < k) continue;

    const meanView = seats.reduce((sum, s) => sum + s.viewScore, 0) / k;
    const minView = Math.min(...seats.map((s) => s.viewScore));
    let spread = 0;
    for (const a of seats) for (const b of seats) spread = Math.max(spread, distance(a, b));
    if (spread > MAX_CLUSTER_SPREAD_M) continue; // not actually close together
    const spreadQ = Math.max(0, 1 - spread / (k * 1.5));
    const priceQ = priceQuality(
      context,
      seats.reduce((sum, s) => sum + s.priceMinor!, 0),
    );
    const viewQ = (0.7 * meanView + 0.3 * minView) / 100;
    results.push({
      kind: 'CLUSTER',
      seats: seats.sort((a, b) => a.rowOrder - b.rowOrder || a.index - b.index),
      score: CLUSTER_FACTOR * (0.5 * viewQ + 0.2 * priceQ + 0.3 * spreadQ),
      features: { meanView, centre: centrality(context, seats), priceQ },
    });
  }
  return results;
}
