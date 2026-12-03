import type { Layout } from '@theatre-buddy/contracts';
import { screenPoint, seatEye, type Vec3 } from '@theatre-buddy/venue-geometry';

/**
 * Framing the overview for any viewport (docs/05 §6). The camera orbits from above and
 * behind the audience; its distance is the smallest at which the whole hall, from the
 * screen to the last row, fits the frame at the viewport's aspect ratio. Portrait phones
 * therefore pull back (and look down more steeply, so the hall's depth runs up the
 * screen) instead of cropping the sides. Pure maths, unit tested.
 */

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

export interface OrbitAngles {
  /** From straight above, radians. */
  polar: number;
  /** Round to the audience's right, radians. */
  azimuth: number;
}

const deg = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * What the overview must show: wall to wall, the screen to just behind the last row, and
 * from the floor up to the top of the picture or the highest eye (balconies).
 */
export function hallBounds(layout: Pick<Layout, 'hall' | 'screen' | 'seats'>): Bounds {
  const { hall, screen } = layout;
  let maxZ = 0;
  let maxY = screenPoint(screen, 0, 1).y;
  for (const seat of layout.seats) {
    if (!Number.isFinite(seat.position.z) || !Number.isFinite(seat.position.y)) continue;
    maxZ = Math.max(maxZ, seat.position.z + seat.depthM);
    maxY = Math.max(maxY, seatEye(seat).y + 0.3);
  }
  if (maxZ === 0) maxZ = hall.depthM;
  return {
    min: { x: -hall.widthM / 2, y: 0, z: 0 },
    max: {
      x: hall.widthM / 2,
      y: Math.min(hall.heightM, maxY),
      z: Math.min(hall.depthM, maxZ + 0.5),
    },
  };
}

/**
 * The points the overview must keep in frame: the picture's four corners and the corners
 * of the seating (from the floor to the highest eye). Walls behind the seats need not fit.
 */
export function framingPoints(layout: Pick<Layout, 'hall' | 'screen' | 'seats'>): Vec3[] {
  const points = [
    screenPoint(layout.screen, -0.5, 0),
    screenPoint(layout.screen, 0.5, 0),
    screenPoint(layout.screen, -0.5, 1),
    screenPoint(layout.screen, 0.5, 1),
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxY = 0;
  for (const seat of layout.seats) {
    const { x, y, z } = seat.position;
    if (![x, y, z, seat.widthM, seat.depthM, seat.eyeHeightM].every(Number.isFinite)) continue;
    minX = Math.min(minX, x - seat.widthM / 2);
    maxX = Math.max(maxX, x + seat.widthM / 2);
    minZ = Math.min(minZ, z - seat.depthM / 2);
    maxZ = Math.max(maxZ, z + seat.depthM / 2);
    maxY = Math.max(maxY, y + seat.eyeHeightM);
  }
  if (minX === Infinity) return [...points, ...corners(hallBounds(layout))];
  return [
    ...points,
    ...corners({ min: { x: minX, y: 0, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } }),
  ];
}

/** Steeper for tall viewports (55° from above when wide, 32° in a tall portrait). */
export function overviewAngles(aspect: number): OrbitAngles {
  const t = clamp((aspect - 0.6) / (1.5 - 0.6), 0, 1);
  return { polar: deg(32 + (55 - 32) * t), azimuth: deg(4 + (14 - 4) * t) };
}

/** Unit vector from the orbit target towards the camera. */
export function orbitDirection({ polar, azimuth }: OrbitAngles): Vec3 {
  return {
    x: Math.sin(polar) * Math.sin(azimuth),
    y: Math.cos(polar),
    z: Math.sin(polar) * Math.cos(azimuth),
  };
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const normalise = (a: Vec3): Vec3 => {
  const l = Math.sqrt(dot(a, a));
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

export function corners({ min, max }: Bounds): Vec3[] {
  const out: Vec3[] = [];
  for (const x of [min.x, max.x])
    for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) out.push({ x, y, z });
  return out;
}

/**
 * The smallest distance from `target` along `direction` at which every point fits inside a
 * perspective frustum (vertical FOV `fovDeg`, width/height `aspect`), with `margin` extra
 * room. For a point p (relative to the target) and a camera at distance D, its depth is
 * p·f + D and it fits when |p·r| ≤ tanH·depth and |p·u| ≤ tanV·depth, so
 * D ≥ |p·r|/tanH − p·f and D ≥ |p·u|/tanV − p·f.
 */
export function fitDistance(
  points: Vec3[],
  target: Vec3,
  direction: Vec3,
  fovDeg: number,
  aspect: number,
  margin = 1.08,
): number {
  const forward = normalise({ x: -direction.x, y: -direction.y, z: -direction.z });
  const right = normalise(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const tanV = Math.tan(deg(fovDeg) / 2) / margin;
  const tanH = tanV * Math.max(0.1, aspect);
  let distance = 0;
  for (const point of points) {
    const p = { x: point.x - target.x, y: point.y - target.y, z: point.z - target.z };
    const along = dot(p, forward);
    distance = Math.max(
      distance,
      Math.abs(dot(p, right)) / tanH - along,
      Math.abs(dot(p, up)) / tanV - along,
    );
  }
  return distance;
}

/** Quadratic Bézier point between a and b, lifted by `lift` metres at the middle. */
export function arcPoint(a: Vec3, b: Vec3, t: number, lift: number, out: Vec3): Vec3 {
  const s = 1 - t;
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2 + lift;
  const cz = (a.z + b.z) / 2;
  out.x = s * s * a.x + 2 * s * t * cx + t * t * b.x;
  out.y = s * s * a.y + 2 * s * t * cy + t * t * b.y;
  out.z = s * s * a.z + 2 * s * t * cz + t * t * b.z;
  return out;
}
