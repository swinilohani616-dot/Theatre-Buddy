import type { Layout } from '@theatre-buddy/contracts';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import { SEAT_FOV_DEG } from './constraints';
import { fitDistance, framingPoints, orbitDirection } from './framing';
import type { OrbitPose } from './seatCamera';

/**
 * Cinematic camera paths (docs/05 §6). Pure maths, unit tested; the rig turns the points
 * into a centripetal Catmull–Rom spline and walks it at constant speed.
 *
 * Into a seat: from wherever the camera is (the elevated top-down view when the viewer
 * opens), it sweeps down to a point above and behind the chosen seat, lined up with the
 * seat's own orientation, rises over the headrest and settles at the seated eye, facing the
 * screen. Every point is computed from the seat's world position and rotation, so the
 * final pose is exactly that seat's view, never a fixed camera position.
 */

/** Keep path points this far inside the walls, floor and ceiling. */
const INSIDE_MARGIN_M = 0.4;

const add = (a: Vec3, b: Vec3, s = 1): Vec3 => ({
  x: a.x + b.x * s,
  y: a.y + b.y * s,
  z: a.z + b.z * s,
});
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

/** Clamps a point inside the hall (with a margin), so a path never passes through a wall. */
export function insideHall(p: Vec3, hall: Layout['hall'], margin = INSIDE_MARGIN_M): Vec3 {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return {
    x: clamp(p.x, -hall.widthM / 2 + margin, hall.widthM / 2 - margin),
    y: clamp(p.y, margin, hall.heightM - margin),
    z: clamp(p.z, margin, hall.depthM - margin),
  };
}

/**
 * The seat's "behind" direction in the floor plane. A seat with rotation θ about +y faces
 * (−sin θ, 0, −cos θ), the convention of `rotationYDeg` (0 faces the screen, −z).
 */
export function seatBack(rotationY: number): Vec3 {
  return { x: Math.sin(rotationY), y: 0, z: Math.cos(rotationY) };
}

/** The elevated, nearly top-down view of the whole hall the viewer opens on. */
export function topDownPose(
  layout: Pick<Layout, 'hall' | 'screen' | 'seats'>,
  aspect = 16 / 9,
): OrbitPose {
  const points = framingPoints(layout);
  const zs = points.map((p) => p.z);
  const target = { x: 0, y: 0, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
  // 14° from straight down, tilted so the screen is at the top of the frame.
  const direction = orbitDirection({ polar: (14 * Math.PI) / 180, azimuth: 0 });
  const distance = fitDistance(points, target, direction, SEAT_FOV_DEG, aspect, 1.12);
  return {
    target,
    position: add(target, direction, Math.max(8, distance)),
  };
}

/**
 * Control points from `from` into the seat: above and behind the seat (along its own
 * orientation), then just over the headrest, then the eye.
 */
export function seatApproachPoints(
  from: Vec3,
  eye: Vec3,
  rotationY: number,
  hall: Layout['hall'],
): Vec3[] {
  const back = seatBack(rotationY);
  const high = insideHall(add(add(eye, back, 3.4), { x: 0, y: 3.2, z: 0 }), hall);
  const overHeadrest = insideHall(add(add(eye, back, 0.95), { x: 0, y: 0.6, z: 0 }), hall, 0.2);
  // A point part-way to the high point keeps the sweep from the overview gentle.
  const sweep = lerp(from, high, 0.45);
  return [from, sweep, high, overHeadrest, eye];
}

/** Control points out of a seat to `to` (the overview): up over the headrest, then away. */
export function seatDeparturePoints(
  eye: Vec3,
  to: Vec3,
  rotationY: number,
  hall: Layout['hall'],
): Vec3[] {
  const back = seatBack(rotationY);
  const rise = insideHall(add(add(eye, back, 0.6), { x: 0, y: 0.9, z: 0 }), hall, 0.2);
  const middle = { ...lerp(rise, to, 0.5), y: Math.max(rise.y, to.y) };
  return [eye, rise, middle, to];
}

/** From one seat's eye to another's: a short glide, lifted just enough to clear the heads between. */
export function seatHopPoints(fromEye: Vec3, toEye: Vec3, hall: Layout['hall']): Vec3[] {
  const distance = Math.hypot(toEye.x - fromEye.x, toEye.y - fromEye.y, toEye.z - fromEye.z);
  const lift = Math.min(1.4, 0.2 + distance * 0.12);
  const middle = insideHall(
    { ...lerp(fromEye, toEye, 0.5), y: Math.max(fromEye.y, toEye.y) + lift },
    hall,
    0.2,
  );
  return [fromEye, middle, toEye];
}

/** A plain path between two orbit poses (overview re-framing). */
export function overviewPoints(from: Vec3, to: Vec3): Vec3[] {
  return [from, lerp(from, to, 0.5), to];
}
