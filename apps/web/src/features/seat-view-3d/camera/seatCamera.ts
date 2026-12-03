import type { Layout, LayoutSeat } from '@theatre-buddy/contracts';
import { screenCentre, screenPoint, seatEye, type Vec3 } from '@theatre-buddy/venue-geometry';
import { MAX_FIT_FOV_DEG, OVERVIEW_LIMITS, SEAT_FOV_DEG } from './constraints';

/**
 * Camera poses from the layout (docs/05 §6). Eye and look target come from
 * `packages/venue-geometry`, the same functions that computed the seat's view metrics,
 * so the picture and the numbers describe the same viewpoint.
 */

/** The eye must be at least this far in front of the picture. */
export const MIN_SCREEN_CLEARANCE_M = 0.5;

export type SeatCameraResult =
  { ok: true; eye: Vec3; target: Vec3 } | { ok: false; reason: string };

const finite = (...values: number[]) => values.every((v) => Number.isFinite(v));
const finiteVec = (v: Vec3) => finite(v.x, v.y, v.z);

/** Is the hall/screen description usable at all? Returns a reason when it is not. */
export function layoutProblem(layout: Pick<Layout, 'hall' | 'screen'>): string | null {
  const { hall, screen } = layout;
  if (!finite(hall.widthM, hall.depthM, hall.heightM) || hall.widthM <= 0)
    return "This hall's dimensions are missing or invalid.";
  if (hall.depthM <= 0 || hall.heightM <= 0)
    return "This hall's dimensions are missing or invalid.";
  if (
    !finite(screen.widthM, screen.heightM, screen.bottomElevationM) ||
    screen.widthM <= 0 ||
    screen.heightM <= 0 ||
    (screen.curvatureRadiusM !== null &&
      (!finite(screen.curvatureRadiusM) || screen.curvatureRadiusM <= 0))
  )
    return "This hall's screen size is missing or invalid.";
  return null;
}

/**
 * How far the picture bulges towards the audience at hall position x. A curved screen
 * wraps around a centre at z = R, so at angle φ it sits at z = R(1 − cos φ) with
 * x = R sin φ. Beyond the picture's edges the edge depth is used.
 */
export function screenSurfaceZ(screen: Layout['screen'], x: number): number {
  const radius = screen.curvatureRadiusM;
  if (!radius) return 0;
  const edge = screenPoint(screen, 0.5, 0);
  const clampedX = Math.min(Math.abs(x), edge.x);
  const phi = Math.asin(Math.min(1, clampedX / radius));
  return radius * (1 - Math.cos(phi));
}

/**
 * Seat-view camera: at the seat's eye, looking at the middle of the picture. Refuses
 * (with a reason) rather than ever putting the camera at NaN, outside the hall or behind
 * the screen (docs/05 §10).
 */
export function seatCameraPose(
  layout: Pick<Layout, 'hall' | 'screen'>,
  seat: Pick<LayoutSeat, 'label' | 'position' | 'rotationYDeg' | 'eyeHeightM'>,
): SeatCameraResult {
  const problem = layoutProblem(layout);
  if (problem) return { ok: false, reason: problem };
  const invalid = {
    ok: false as const,
    reason: `The view from ${seat.label} can't be shown: the seat's position in this hall's layout is invalid.`,
  };
  if (!finiteVec(seat.position) || !finite(seat.rotationYDeg, seat.eyeHeightM)) return invalid;
  if (seat.eyeHeightM <= 0) return invalid;

  const eye = seatEye(seat);
  const target = screenCentre(layout.screen);
  const { hall } = layout;
  const inside =
    Math.abs(eye.x) <= hall.widthM / 2 &&
    eye.y > 0 &&
    eye.y < hall.heightM &&
    eye.z > 0 &&
    eye.z <= hall.depthM;
  if (!finiteVec(eye) || !inside) return invalid;
  if (eye.z < screenSurfaceZ(layout.screen, eye.x) + MIN_SCREEN_CLEARANCE_M) return invalid;
  return { ok: true, eye, target };
}

export interface OrbitPose {
  position: Vec3;
  target: Vec3;
}

/**
 * Default overview: orbiting the middle of the seating, from above and behind the last
 * row, slightly to the right so the rake reads in depth.
 */
export function overviewPose(layout: Pick<Layout, 'hall' | 'seats'>): OrbitPose {
  const { hall } = layout;
  const zs = layout.seats.map((s) => s.position.z).filter(Number.isFinite);
  const middleZ = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : hall.depthM / 2;
  const target = { x: 0, y: 1, z: Math.min(hall.depthM, Math.max(0, middleZ)) };
  const distance = Math.min(
    OVERVIEW_LIMITS.maxDistance,
    Math.max(OVERVIEW_LIMITS.minDistance, Math.hypot(hall.widthM, hall.depthM) * 0.95),
  );
  const polar = (52 * Math.PI) / 180; // from straight above
  const azimuth = (14 * Math.PI) / 180; // round to the audience's right
  return {
    target,
    position: {
      x: target.x + distance * Math.sin(polar) * Math.sin(azimuth),
      y: target.y + distance * Math.cos(polar),
      z: target.z + distance * Math.sin(polar) * Math.cos(azimuth),
    },
  };
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const normalise = (a: Vec3): Vec3 => {
  const length = Math.sqrt(dot(a, a));
  return { x: a.x / length, y: a.y / length, z: a.z / length };
};

/**
 * "Fit screen": the smallest vertical FOV (never below the standard 50°) at which the
 * whole picture fits the frame when looking at the screen centre. For each point on the
 * picture's outline we project onto the camera basis (forward f, right r, up u): the
 * half-angle needed is atan(|p·u| / p·f) vertically, and the horizontal half-angle is
 * converted to vertical through the aspect ratio: tan(v/2) = tan(h/2) / aspect.
 */
export function fitScreenFov(
  eye: Vec3,
  target: Vec3,
  screen: Layout['screen'],
  aspect: number,
): number {
  const forward = normalise(sub(target, eye));
  const right = normalise(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  let tanHalf = Math.tan(((SEAT_FOV_DEG / 2) * Math.PI) / 180);
  for (const u of [-0.5, -0.25, 0, 0.25, 0.5]) {
    for (const v of [0, 1]) {
      const p = sub(screenPoint(screen, u, v), eye);
      const depth = dot(p, forward);
      if (depth <= 0.01) return MAX_FIT_FOV_DEG;
      const vertical = Math.abs(dot(p, up)) / depth;
      const horizontal = Math.abs(dot(p, right)) / depth / Math.max(0.1, aspect);
      tanHalf = Math.max(tanHalf, vertical * 1.06, horizontal * 1.06); // 6% breathing room
    }
  }
  return Math.min(MAX_FIT_FOV_DEG, (2 * Math.atan(tanHalf) * 180) / Math.PI);
}
