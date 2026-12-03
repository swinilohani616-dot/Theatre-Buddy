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

export { categoryTones, TONE_HEX, type SeatTone } from '../../seat-map/seat-tones';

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
