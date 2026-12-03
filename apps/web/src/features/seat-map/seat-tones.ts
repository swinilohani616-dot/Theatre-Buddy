import type { Money, SeatType } from '@theatre-buddy/contracts';

/**
 * One seat colour rule for the 2D map and the 3D scene, so a seat looks the same in both
 * (docs/13 §1): categories with recliners are lagoon, the cheapest other category is a warm
 * neutral, and every dearer one is premium velvet. The hexes repeat the stage tokens in
 * theme.css (SVG and three.js both need literal colours).
 */
export type SeatTone = 'regular' | 'premium' | 'recliner';

export const TONE_HEX: Record<SeatTone, string> = {
  regular: '#8E897D',
  premium: '#E0607E',
  recliner: '#4FC1B6',
};

interface ToneInput {
  categoryId: string;
  type: SeatType;
  price: Money | null;
}

/**
 * Which stage colour each seat category gets. Categories with recliners are lagoon; of the
 * rest, the cheapest category (and any category without a price) is regular, and every
 * dearer one is premium velvet. A hall with a single non-recliner category is all regular.
 */
export function categoryTones(seats: Iterable<ToneInput>): Map<string, SeatTone> {
  const recliner = new Set<string>();
  const prices = new Map<string, number | null>();
  for (const seat of seats) {
    if (seat.type === 'RECLINER') recliner.add(seat.categoryId);
    if (!prices.has(seat.categoryId)) prices.set(seat.categoryId, seat.price?.amountMinor ?? null);
  }
  const others = [...prices].filter(([id]) => !recliner.has(id));
  const priced = others.map(([, price]) => price).filter((p): p is number => p !== null);
  const cheapest = priced.length ? Math.min(...priced) : null;
  const tones = new Map<string, SeatTone>();
  for (const id of recliner) tones.set(id, 'recliner');
  for (const [id, price] of others) {
    tones.set(id, price === null || cheapest === null || price <= cheapest ? 'regular' : 'premium');
  }
  return tones;
}
