import type { MapSeatState } from '../../seat-map/model';

/**
 * The 3D scene's colours. The stage tokens (docs/13 §1) are repeated for the chrome around
 * the canvas; the auditorium itself uses ROOM and SEAT_3D below: charcoal upholstery,
 * muted grey for booked seats and electric blue (#4C7DFF) for the seats that are yours.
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
  /** Your seats in 3D (and the viewer's accents). */
  seatBlue: '#4C7DFF',
} as const;

/**
 * Materials of the room: a modern luxury auditorium in dark charcoal, lit by warm-white LED
 * strips and the teal-emerald glow of the picture, so the screen is the brightest thing.
 */
export const ROOM = {
  wall: '#16171A',
  ceiling: '#0B0C0E',
  screenWall: '#060708',
  floor: '#15161A',
  riser: '#1A1B1F',
  nosing: '#2C2D31',
  /** Fabric-wrapped acoustic panels, two close charcoals. */
  panelA: '#212226',
  panelB: '#1C1D21',
  /** Panel reveals and the joints between them. */
  reveal: '#0A0B0D',
  /** Ceiling baffles. */
  baffle: '#131417',
  /** Carpet: charcoal with a cool undertone. */
  carpet: '#1D1F24',
  aisleCarpet: '#24262C',
  curtain: '#101215',
  masking: '#030304',
  element: '#26272B',
  /** The empty, lit screen (no poster): deep teal. */
  glow: '#3FB8A4',
  /** The light the empty screen throws: a cool teal-emerald. */
  screenLight: '#5FD0BC',
  /** Warm-white LEDs: wall strips, cove, step nosings. */
  led: '#FFD7A3',
  /** Step lights and wall sconces. */
  lamp: '#FFC873',
  /** Recessed downlights in the ceiling. */
  downlight: '#FFE6C4',
  exit: '#3CCF7F',
  silhouette: '#17181B',
  /** Seat frames: armrest covers, standards, back shells. */
  frame: '#17181B',
  /** Brushed metal trim (cupholders). */
  metal: '#8A8D93',
} as const;

/** The 3D seat states (independent of category): available charcoal, booked muted grey. */
export const SEAT_3D = {
  available: '#2A2D33',
  held: '#43464C',
  booked: '#64676D',
  /** Seats that are yours: electric blue. */
  selected: '#4C7DFF',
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
 * or reserved for you) are electric blue, available seats dark charcoal with a faint tint
 * of their category's colour (so premium and recliner rows still read), seats someone else
 * is holding a lighter charcoal, and booked or unsellable seats a muted grey.
 */
export function seatColour(state: MapSeatState, toneHex: string, selected: boolean): string {
  if (selected || state === 'M') return SEAT_3D.selected;
  if (state === 'A') return mix(SEAT_3D.available, toneHex, 0.14);
  if (state === 'H') return SEAT_3D.held;
  return SEAT_3D.booked;
}

/** How strongly a seat glows (0 = not at all): yours glow softly blue. */
export function seatGlow(state: MapSeatState, selected: boolean): number {
  if (state === 'M') return 0.5;
  if (selected) return 0.42;
  return 0;
}
