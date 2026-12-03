import type { ScreenSpec, ViewMetrics } from '@theatre-buddy/contracts';
import type { GeneratedLayout, GeneratedSeat, Vec3 } from './types.js';

/** The eye sits this far behind the seat centre (the head rests against the backrest). */
export const EYE_BACK_OFFSET_M = 0.1;
/** Head of the person in front: a sphere this big, centred this far above their eye. */
export const HEAD_RADIUS_M = 0.1;
export const HEAD_ABOVE_EYE_M = 0.08;

const SAMPLE_COLUMNS = 9;
const SAMPLE_ROWS = 5;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const length = (a: Vec3) => Math.sqrt(dot(a, a));
function angleBetween(a: Vec3, b: Vec3): number {
  const cos = dot(a, b) / (length(a) * length(b));
  return Math.acos(Math.min(1, Math.max(-1, cos)));
}

/** Where a seated person's eyes are (docs/05 §3.5). */
export function seatEye(
  seat: Pick<GeneratedSeat, 'position' | 'rotationYDeg' | 'eyeHeightM'>,
): Vec3 {
  const theta = (seat.rotationYDeg * Math.PI) / 180;
  // Backwards is the opposite of the facing direction (−sin θ, −cos θ) in the x/z plane.
  return {
    x: seat.position.x + EYE_BACK_OFFSET_M * Math.sin(theta),
    y: seat.position.y + seat.eyeHeightM,
    z: seat.position.z + EYE_BACK_OFFSET_M * Math.cos(theta),
  };
}

/**
 * A point on the picture. u ∈ [−½, ½] across the width, v ∈ [0, 1] bottom to top.
 * Curved screens bend towards the audience around a centre at z = R.
 */
export function screenPoint(screen: ScreenSpec, u: number, v: number): Vec3 {
  const y = screen.bottomElevationM + v * screen.heightM;
  const radius = screen.curvatureRadiusM;
  if (!radius) return { x: u * screen.widthM, y, z: 0 };
  const phi = (u * screen.widthM) / radius;
  return { x: radius * Math.sin(phi), y, z: radius * (1 - Math.cos(phi)) };
}

/** The point the seat-view camera looks at: the middle of the picture. */
export function screenCentre(screen: ScreenSpec): Vec3 {
  return screenPoint(screen, 0, 0.5);
}

/** Does the segment from `from` to `to` pass through the sphere? */
function segmentHitsSphere(from: Vec3, to: Vec3, centre: Vec3, radius: number): boolean {
  const d = sub(to, from);
  const t = Math.min(1, Math.max(0, dot(sub(centre, from), d) / dot(d, d)));
  const closest = { x: from.x + t * d.x, y: from.y + t * d.y, z: from.z + t * d.z };
  return dot(sub(closest, centre), sub(closest, centre)) < radius * radius;
}

/** Slab test: does the segment cross the axis-aligned box (centre x/z, floor y, size w/h/d)? */
function segmentHitsBox(
  from: Vec3,
  to: Vec3,
  box: { x: number; y: number; z: number; w: number; h: number; d: number },
): boolean {
  const min = { x: box.x - box.w / 2, y: box.y, z: box.z - box.d / 2 };
  const max = { x: box.x + box.w / 2, y: box.y + box.h, z: box.z + box.d / 2 };
  let tMin = 0;
  let tMax = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const delta = to[axis] - from[axis];
    if (Math.abs(delta) < 1e-9) {
      if (from[axis] < min[axis] || from[axis] > max[axis]) return false;
      continue;
    }
    let t1 = (min[axis] - from[axis]) / delta;
    let t2 = (max[axis] - from[axis]) / delta;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }
  return true;
}

/** Linear interpolation through (x, y) breakpoints, clamped at both ends. */
export function piecewise(points: [number, number][], x: number): number {
  if (x <= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    const [x0, y0] = points[i - 1]!;
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points[points.length - 1]![1];
}

/**
 * Scoring curves (docs/05 §7). Horizontal viewing angle: SMPTE recommends ≥ 30°,
 * THX ~36–40°; very wide angles force head turning. Off-axis: distortion grows past
 * ~15°. Neck: looking up more than ~35° to the top of the picture is uncomfortable.
 */
const ANGLE_CURVE: [number, number][] = [
  [10, 0.1],
  [25, 0.6],
  [33, 1],
  [45, 1],
  [60, 0.5],
  [80, 0.1],
];
const OFF_AXIS_CURVE: [number, number][] = [
  [0, 1],
  [15, 0.9],
  [35, 0.4],
  [55, 0],
];
const NECK_CURVE: [number, number][] = [
  [0, 1],
  [25, 1],
  [35, 0.6],
  [50, 0],
];
const WEIGHTS = { angle: 0.35, offAxis: 0.2, neck: 0.15, clearView: 0.3 };

/** 0–100 view quality from the metrics. */
export function viewScore(m: ViewMetrics): number {
  const score =
    WEIGHTS.angle * piecewise(ANGLE_CURVE, m.horizontalViewingAngleDeg) +
    WEIGHTS.offAxis * piecewise(OFF_AXIS_CURVE, m.offAxisDeg) +
    WEIGHTS.neck * piecewise(NECK_CURVE, m.verticalAngleToTopDeg) +
    WEIGHTS.clearView * (1 - m.obstruction);
  return Math.round(score * 100);
}

interface Blocker {
  head: Vec3;
}

/**
 * Metrics for every seat. Obstruction assumes every seat in front is occupied (worst case)
 * and casts rays from the eye to a 9 × 5 grid on the picture; the lower half counts double
 * because subtitles live there. Each seat only tests heads inside its own view frustum, so
 * the cost is roughly O(seats × nearby heads × 45) rather than O(seats²).
 */
export function computeViewMetrics(layout: GeneratedLayout): ViewMetrics[] {
  const { screen } = layout;
  const centre = screenCentre(screen);
  const left = screenPoint(screen, -0.5, 0.5);
  const right = screenPoint(screen, 0.5, 0.5);
  const top = screen.bottomElevationM + screen.heightM;

  const samples: { point: Vec3; weight: number }[] = [];
  for (let j = 0; j < SAMPLE_ROWS; j++) {
    const v = (j + 0.5) / SAMPLE_ROWS;
    for (let i = 0; i < SAMPLE_COLUMNS; i++) {
      const u = (i + 0.5) / SAMPLE_COLUMNS - 0.5;
      samples.push({ point: screenPoint(screen, u, v), weight: v < 0.5 ? 2 : 1 });
    }
  }
  const totalWeight = samples.reduce((sum, s) => sum + s.weight, 0);

  const eyes = layout.seats.map(seatEye);
  const heads: Blocker[] = eyes.map((eye) => ({
    head: { x: eye.x, y: eye.y + HEAD_ABOVE_EYE_M, z: eye.z },
  }));
  const walls = layout.elements.filter((e) => e.blocksView).map((e) => e.box);

  return layout.seats.map((_, index) => {
    const eye = eyes[index]!;
    const horizontal = Math.hypot(eye.x - centre.x, eye.z - centre.z);

    // Heads that can possibly cut a ray from this eye to the picture.
    const candidates = heads.filter(({ head }, other) => {
      if (other === index || head.z >= eye.z - 0.2) return false;
      const t = (eye.z - head.z) / eye.z; // how far along the way to the screen the head is
      if (t <= 0 || t >= 1) return false;
      const minX =
        Math.min(eye.x + t * (left.x - eye.x), eye.x + t * (right.x - eye.x)) - HEAD_RADIUS_M;
      const maxX =
        Math.max(eye.x + t * (left.x - eye.x), eye.x + t * (right.x - eye.x)) + HEAD_RADIUS_M;
      const minY = eye.y + t * (screen.bottomElevationM - eye.y) - HEAD_RADIUS_M;
      const maxY = eye.y + t * (top - eye.y) + HEAD_RADIUS_M;
      return head.x >= minX && head.x <= maxX && head.y >= minY && head.y <= maxY;
    });

    let blockedWeight = 0;
    for (const sample of samples) {
      const blocked =
        candidates.some(({ head }) => segmentHitsSphere(eye, sample.point, head, HEAD_RADIUS_M)) ||
        walls.some((box) => segmentHitsBox(eye, sample.point, box));
      if (blocked) blockedWeight += sample.weight;
    }

    const distance = length(sub(centre, eye));
    return {
      distanceM: round2(distance),
      distanceInScreenWidths: round2(distance / screen.widthM),
      horizontalViewingAngleDeg: round1(toDeg(angleBetween(sub(left, eye), sub(right, eye)))),
      offAxisDeg: round1(toDeg(Math.atan2(Math.abs(eye.x - centre.x), eye.z - centre.z))),
      verticalAngleToTopDeg: round1(toDeg(Math.atan2(top - eye.y, horizontal))),
      obstruction: round2(blockedWeight / totalWeight),
    };
  });
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
