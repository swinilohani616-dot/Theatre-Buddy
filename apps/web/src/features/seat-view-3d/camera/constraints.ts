import type { Vec3 } from '@theatre-buddy/venue-geometry';

/**
 * Camera limits (docs/05 §6). Angles are in radians unless the name says otherwise.
 *
 * Heading convention, the same as a Three.js rotation about +y: heading 0 looks down −z
 * (at the screen), and a positive heading turns towards −x (the audience's left). This
 * matches `rotationYDeg` on seats, so a seat's facing direction is a heading.
 */

/** One vertical field of view for every seat, so views can be compared honestly. */
export const SEAT_FOV_DEG = 50;
/** "Fit screen" never widens beyond this: past ~120° the perspective is too distorted to read. */
export const MAX_FIT_FOV_DEG = 120;

const deg = (d: number) => (d * Math.PI) / 180;

export const LOOK_LIMITS = {
  /** Look left or right at most this far from the direction of the screen centre. */
  yaw: deg(70),
  /** Absolute pitch: 0 is level, positive looks up. */
  pitchMin: deg(-25),
  pitchMax: deg(45),
};

export const OVERVIEW_LIMITS = {
  /** camera-controls polar angle: 0 looks straight down from above. */
  minPolar: deg(20),
  maxPolar: deg(80),
  minDistance: 8,
  maxDistance: 35,
};

/** Where the user is looking from a seat: yaw relative to the screen direction, absolute pitch. */
export interface Look {
  yaw: number;
  pitch: number;
}

/** Heading and pitch of a direction vector (it need not be normalised). */
export function headingPitch(direction: Vec3): { heading: number; pitch: number } {
  return {
    heading: Math.atan2(-direction.x, -direction.z),
    pitch: Math.atan2(direction.y, Math.hypot(direction.x, direction.z)),
  };
}

/**
 * Unit direction for a heading and pitch: the inverse of `headingPitch`. Writes into `out`
 * when given, so the per-frame camera update allocates nothing.
 */
export function lookDirection(
  heading: number,
  pitch: number,
  out: Vec3 = { x: 0, y: 0, z: 0 },
): Vec3 {
  out.x = -Math.sin(heading) * Math.cos(pitch);
  out.y = Math.sin(pitch);
  out.z = -Math.cos(heading) * Math.cos(pitch);
  return out;
}

/**
 * Keeps a look inside the limits. `basePitch` is the pitch towards the screen centre; the
 * pitch range is widened to include it so "look at the screen" is always allowed (a very
 * high balcony could look down more than 25°).
 */
export function clampLook(look: Look, basePitch: number): Look {
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  return {
    yaw: clamp(look.yaw, -LOOK_LIMITS.yaw, LOOK_LIMITS.yaw),
    pitch: clamp(
      look.pitch,
      Math.min(LOOK_LIMITS.pitchMin, basePitch),
      Math.max(LOOK_LIMITS.pitchMax, basePitch),
    ),
  };
}

/**
 * A pointer drag of (dx, dy) CSS pixels turns the view so the scene follows the pointer:
 * one viewport height of drag turns the camera by one vertical field of view.
 */
export function dragLook(
  look: Look,
  dxPx: number,
  dyPx: number,
  viewportHeightPx: number,
  fovDeg: number,
  basePitch: number,
): Look {
  const radiansPerPx = deg(fovDeg) / Math.max(1, viewportHeightPx);
  // Dragging right pulls the scene right, so the camera turns left (positive heading).
  return clampLook(
    { yaw: look.yaw + dxPx * radiansPerPx, pitch: look.pitch + dyPx * radiansPerPx },
    basePitch,
  );
}
