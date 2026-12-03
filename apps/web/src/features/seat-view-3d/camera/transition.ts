/**
 * Camera transition timing (docs/05 §6, docs/11 §7). The flight between the overview and
 * a seat is the "house lights down" moment; hopping to a neighbouring seat is shorter
 * because the camera only moves half a metre.
 */
export const TRANSITION_MS = 900;
export const SEAT_HOP_MS = 450;

/** Symmetric cubic ease-in-out: slow start, fast middle, gentle arrival. */
export function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export type TransitionKind = 'flight' | 'hop' | 'cut';

/**
 * How the camera gets from where it is to where it should be. Reduced motion always cuts;
 * changing mode is a flight; moving between seats while in seat view is a hop.
 */
export function transitionKind(
  fromMode: 'overview' | 'seat' | null,
  toMode: 'overview' | 'seat',
  reducedMotion: boolean,
): TransitionKind {
  if (reducedMotion || fromMode === null) return 'cut';
  if (fromMode === 'seat' && toMode === 'seat') return 'hop';
  return 'flight';
}

export function transitionDuration(kind: TransitionKind): number {
  return kind === 'flight' ? TRANSITION_MS : kind === 'hop' ? SEAT_HOP_MS : 0;
}
