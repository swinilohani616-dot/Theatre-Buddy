/**
 * Camera transition timing (docs/05 §6, docs/11 §7). The flight from the overview down into
 * a seat is the "house lights down" moment, long enough to read as one continuous camera
 * move; rising back out is quicker, and hopping to another seat is a short glide.
 */
export const TRANSITION_MS = 2600;
export const RETURN_MS = 1500;
export const SEAT_HOP_MS = 750;
/** On first open the top-down view holds this long before the camera starts to move. */
export const INTRO_HOLD_MS = 450;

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

export function transitionDuration(
  kind: TransitionKind,
  toMode: 'overview' | 'seat' = 'seat',
): number {
  if (kind === 'cut') return 0;
  if (kind === 'hop') return SEAT_HOP_MS;
  return toMode === 'seat' ? TRANSITION_MS : RETURN_MS;
}
