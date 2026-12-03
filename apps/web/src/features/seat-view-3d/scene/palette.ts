import type { Money, SeatType } from '@theatre-buddy/contracts';
import type { MapSeatState } from '../../seat-map/model';

/**
 * The 3D scene's colours, from the stage tokens (docs/13 §1): the auditorium is the black
 * "stage" box, seats use the stage seat palette (velvet for premium, lagoon for recliners,
 * a warm neutral for regular seats) and signal orange marks the seats that are yours.
 * Three.js takes colours as hex strings, so the tokens are repeated here; keep them in step
 * with theme.css.
 */
export const STAGE = {
  stage: '#0D0D0D',
  raised: '#1A1A18',
  line: '#3A3935',
  bone: '#EEEDE8',
  boneMuted: '#A9A69C',
  signal: '#FF4F1F',
  marquee: '#F4C21B',
  velvet: '#E0607E',
  lagoon: '#4FC1B6',
  /** Regular seats: a warm neutral fabric that reads on black without competing. */
  neutral: '#8E897D',
} as const;

/** Materials of the room: dark, warm and matte, so the screen is the brightest thing. */
export const ROOM = {
  wall: '#1C1B19',
  ceiling: '#0E0E0D',
  screenWall: '#0A0A0A',
  floor: '#1A1917',
  riser: '#1F1E1B',
  nosing: '#3A3935',
  panelA: '#272521',
  panelB: '#22201D',
  curtain: '#2B1519',
  masking: '#050505',
  element: '#2C2A26',
  /** The warm white of an empty, lit screen (no poster). */
  glow: '#F3ECDF',
  /** Step lights and wall sconces. */
  lamp: '#FFC873',
  exit: '#3CCF7F',
  silhouette: '#1E1D1B',
} as const;

export type SeatTone = 'regular' | 'premium' | 'recliner';

export const TONE_HEX: Record<SeatTone, string> = {
  regular: STAGE.neutral,
  premium: STAGE.velvet,
  recliner: STAGE.lagoon,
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

function parse(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function mix(hexA: string, hexB: string, amountOfB: number): string {
  const a = parse(hexA);
  const b = parse(hexB);
  const channel = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * amountOfB);
  return `#${((channel(0) << 16) | (channel(1) << 8) | channel(2)).toString(16).padStart(6, '0')}`;
}

/**
 * Seat fabric colour in 3D, from the same seat state the 2D map uses: your seats (selected
 * or reserved for you) are signal orange, available seats wear their category's stage
 * colour, seats someone else is holding are the category colour half-dimmed, and booked or
 * unsellable seats fade into the dark.
 */
export function seatColour(state: MapSeatState, toneHex: string, selected: boolean): string {
  if (selected || state === 'M') return STAGE.signal;
  if (state === 'A') return toneHex;
  if (state === 'H') return mix(toneHex, STAGE.raised, 0.6);
  return mix(toneHex, STAGE.raised, 0.78);
}

/** How strongly a seat glows (0 = not at all): yours glow signal orange. */
export function seatGlow(state: MapSeatState, selected: boolean): number {
  if (state === 'M') return 0.75;
  if (selected) return 0.6;
  return 0;
}
