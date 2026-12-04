import { INTRO_TIMING as T } from './intro-config';

/**
 * The intro's steps, in order. Components compare phases with `atLeast`, so each one only
 * says when its own change starts.
 */
export const PHASES = [
  'card', // the seat map card draws in
  'cursor', // the cursor glides to row F
  'hover', // seats lift, tooltip
  'selected', // seats fill gold, footer updates
  'toPreview', // the cursor moves to Preview
  'press', // Preview pressed
  'crossfade', // 2D grid → 3D canvas (top-down)
  'flight', // the camera flies into the seat
  'reveal', // card fades, headline on the screen
  'done', // subline and CTA; idle breathing
  'leaving', // into the screen, fade to black
] as const;
export type Phase = (typeof PHASES)[number];

export function atLeast(phase: Phase, step: Phase): boolean {
  return PHASES.indexOf(phase) >= PHASES.indexOf(step);
}

/** When each phase starts, from INTRO_TIMING (the 3D steps may wait for the scene). */
export const PHASE_START: Record<Exclude<Phase, 'card' | 'leaving'>, number> = {
  cursor: T.cursorEnter,
  hover: T.hover,
  selected: T.click,
  toPreview: T.cursorToPreview,
  press: T.previewPress,
  crossfade: T.crossfade,
  flight: T.flight,
  reveal: T.reveal,
  done: T.done,
};
