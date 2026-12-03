/**
 * Keyboard control of the 3D view while it has focus (docs/05 §6). Arrow keys look around
 * from a seat or orbit the overview; + and − zoom the overview, and from a seat − widens to
 * "Fit screen" and + returns to the honest 50° view (the seat view never zooms in: it must
 * stay the truth for that seat). Page Up / Page Down change seat and are handled by the
 * viewer, not here. Pure, so it is unit tested.
 */

export type KeyAction =
  | { kind: 'look'; yaw: number; pitch: number }
  | { kind: 'orbit'; azimuth: number; polar: number }
  | { kind: 'zoom'; direction: 1 | -1 }
  | { kind: 'fit'; on: boolean };

/** One arrow press turns the view this far from a seat. */
export const LOOK_STEP = (5 * Math.PI) / 180;
/** One arrow press orbits the overview this far. */
export const ORBIT_STEP = (10 * Math.PI) / 180;

export function keyAction(key: string, mode: 'seat' | 'overview'): KeyAction | null {
  const seat = mode === 'seat';
  switch (key) {
    case 'ArrowLeft':
      // Positive yaw / azimuth turns the camera to the audience's left.
      return seat
        ? { kind: 'look', yaw: LOOK_STEP, pitch: 0 }
        : { kind: 'orbit', azimuth: -ORBIT_STEP, polar: 0 };
    case 'ArrowRight':
      return seat
        ? { kind: 'look', yaw: -LOOK_STEP, pitch: 0 }
        : { kind: 'orbit', azimuth: ORBIT_STEP, polar: 0 };
    case 'ArrowUp':
      return seat
        ? { kind: 'look', yaw: 0, pitch: LOOK_STEP }
        : { kind: 'orbit', azimuth: 0, polar: -ORBIT_STEP / 2 };
    case 'ArrowDown':
      return seat
        ? { kind: 'look', yaw: 0, pitch: -LOOK_STEP }
        : { kind: 'orbit', azimuth: 0, polar: ORBIT_STEP / 2 };
    case '+':
    case '=':
      return seat ? { kind: 'fit', on: false } : { kind: 'zoom', direction: 1 };
    case '-':
    case '_':
      return seat ? { kind: 'fit', on: true } : { kind: 'zoom', direction: -1 };
    default:
      return null;
  }
}
