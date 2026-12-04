import { screenCentre, screenPoint, seatEye } from '@theatre-buddy/venue-geometry';
import { describe, expect, it } from 'vitest';
import { makeLayout } from '../../../test/layout-fixture';
import {
  clampLook,
  dragLook,
  headingPitch,
  LOOK_LIMITS,
  lookDirection,
  MAX_FIT_FOV_DEG,
  OVERVIEW_LIMITS,
  SEAT_FOV_DEG,
} from './constraints';
import {
  fitScreenFov,
  layoutProblem,
  overviewPose,
  screenSurfaceZ,
  seatCameraPose,
} from './seatCamera';
import { easeInOutCubic, TRANSITION_MS, transitionDuration, transitionKind } from './transition';

const layout = makeLayout();
const seat = (label: string) => layout.seats.find((s) => s.label === label)!;
const rad = (deg: number) => (deg * Math.PI) / 180;

describe('seat camera', () => {
  it('puts the eye where venue-geometry says and looks at the screen centre', () => {
    const b5 = seat('B5');
    const pose = seatCameraPose(layout, b5);
    if (!pose.ok) throw new Error(pose.reason);
    // Golden numbers: row B is 5 m from the screen on a 0.3 m step; a standard seat's eye is
    // 1.15 m above the floor and 0.1 m behind the seat centre.
    expect(pose.eye.x).toBeCloseTo(b5.position.x, 10);
    expect(pose.eye.y).toBeCloseTo(0.3 + 1.15, 10);
    expect(pose.eye.z).toBeCloseTo(5.1, 10);
    expect(pose.eye).toEqual(seatEye(b5));
    // The 8 × 3.5 m picture starts 1 m up: its centre is 2.75 m above the floor.
    expect(pose.target).toEqual({ x: 0, y: 2.75, z: 0 });
    expect(pose.target).toEqual(screenCentre(layout.screen));
  });

  it('never places the camera at NaN, outside the hall or behind the screen', () => {
    const b5 = seat('B5');
    const cases = [
      { ...b5, position: { ...b5.position, x: Number.NaN } },
      { ...b5, eyeHeightM: Number.POSITIVE_INFINITY },
      { ...b5, eyeHeightM: 0 },
      { ...b5, position: { ...b5.position, x: 6.5 } }, // past the side wall (hall is 12 m wide)
      { ...b5, position: { ...b5.position, z: 12 } }, // past the back wall
      { ...b5, position: { ...b5.position, y: 6 } }, // eye above the 7 m ceiling
      { ...b5, position: { ...b5.position, z: -2 } }, // behind the screen
      { ...b5, position: { ...b5.position, z: 0.2 } }, // pressed against the picture
    ];
    for (const broken of cases) {
      const pose = seatCameraPose(layout, broken);
      expect(pose.ok).toBe(false);
      if (!pose.ok) expect(pose.reason).toMatch(/view from B5 can't be shown/);
    }
    expect(
      seatCameraPose({ ...layout, hall: { ...layout.hall, heightM: Number.NaN } }, b5),
    ).toEqual({
      ok: false,
      reason: "This hall's dimensions are missing or invalid.",
    });
  });

  it('knows how far a curved screen bulges towards the audience', () => {
    const curvedScreen = { ...layout.screen, curvatureRadiusM: 20 };
    expect(screenSurfaceZ(layout.screen, 3)).toBe(0);
    expect(screenSurfaceZ(curvedScreen, 0)).toBe(0);
    const edge = screenPoint(curvedScreen, 0.5, 0);
    expect(screenSurfaceZ(curvedScreen, edge.x)).toBeCloseTo(edge.z, 10);
    expect(screenSurfaceZ(curvedScreen, 50)).toBeCloseTo(edge.z, 10); // clamped at the edge
  });

  it('flags unusable hall and screen dimensions', () => {
    expect(layoutProblem(layout)).toBeNull();
    expect(layoutProblem({ ...layout, hall: { ...layout.hall, widthM: 0 } })).not.toBeNull();
    expect(
      layoutProblem({ ...layout, screen: { ...layout.screen, curvatureRadiusM: Number.NaN } }),
    ).not.toBeNull();
  });
});

describe('look-around limits', () => {
  it('clamps yaw to ±70° and pitch to −25…+45°', () => {
    expect(clampLook({ yaw: rad(100), pitch: rad(60) }, 0)).toEqual({
      yaw: LOOK_LIMITS.yaw,
      pitch: LOOK_LIMITS.pitchMax,
    });
    expect(clampLook({ yaw: rad(-100), pitch: rad(-60) }, 0)).toEqual({
      yaw: -LOOK_LIMITS.yaw,
      pitch: LOOK_LIMITS.pitchMin,
    });
    const inside = { yaw: rad(30), pitch: rad(10) };
    expect(clampLook(inside, 0)).toEqual(inside);
    expect(LOOK_LIMITS.yaw).toBeCloseTo(rad(70), 12);
  });

  it('always allows looking straight at the screen, even from a steep balcony', () => {
    const steepDown = rad(-32);
    expect(clampLook({ yaw: 0, pitch: steepDown }, steepDown).pitch).toBeCloseTo(steepDown, 12);
    expect(clampLook({ yaw: 0, pitch: rad(-50) }, steepDown).pitch).toBeCloseTo(steepDown, 12);
  });

  it('turns with the pointer: one viewport height of drag is one field of view', () => {
    const start = { yaw: 0, pitch: 0 };
    const right = dragLook(start, 100, 0, 1000, 50, 0);
    expect(right.yaw).toBeCloseTo(rad(5), 12); // scene follows the pointer: camera turns left
    expect(right.pitch).toBe(0);
    const far = dragLook(start, 100_000, -100_000, 1000, 50, 0);
    expect(far).toEqual({ yaw: LOOK_LIMITS.yaw, pitch: LOOK_LIMITS.pitchMin });
  });

  it('uses the seat rotation convention for headings', () => {
    // Heading θ must equal a Three.js rotation of the default facing (0, 0, −1) about +y.
    for (const theta of [0, 0.4, -1.1]) {
      const d = lookDirection(theta, 0);
      expect(d.x).toBeCloseTo(-Math.sin(theta), 12);
      expect(d.z).toBeCloseTo(-Math.cos(theta), 12);
      const back = headingPitch(d);
      expect(back.heading).toBeCloseTo(theta, 12);
      expect(back.pitch).toBeCloseTo(0, 12);
    }
    expect(headingPitch(lookDirection(0.3, 0.2)).pitch).toBeCloseTo(0.2, 12);
  });
});

describe('fit screen', () => {
  it('keeps 50° when the picture already fits, and widens it for front rows', () => {
    const back = seatCameraPose(layout, seat('C6'));
    const front = seatCameraPose(layout, seat('A2'));
    if (!back.ok || !front.ok) throw new Error('invalid fixture');
    const aspect = 16 / 9;
    expect(fitScreenFov(back.eye, back.target, layout.screen, aspect)).toBeGreaterThanOrEqual(
      SEAT_FOV_DEG,
    );
    const wide = fitScreenFov(front.eye, front.target, layout.screen, 0.6); // portrait phone
    expect(wide).toBeGreaterThan(SEAT_FOV_DEG);
    expect(wide).toBeLessThanOrEqual(MAX_FIT_FOV_DEG);
  });

  it('fits every corner of the picture inside the frame', () => {
    const pose = seatCameraPose(layout, seat('A2'));
    if (!pose.ok) throw new Error(pose.reason);
    const aspect = 1.2;
    const fov = fitScreenFov(pose.eye, pose.target, layout.screen, aspect);
    const tanV = Math.tan(rad(fov / 2));
    const f = norm(sub(pose.target, pose.eye));
    const r = norm(cross(f, { x: 0, y: 1, z: 0 }));
    const u = cross(r, f);
    for (const [cu, cv] of [
      [-0.5, 0],
      [0.5, 0],
      [-0.5, 1],
      [0.5, 1],
    ] as const) {
      const p = sub(screenPoint(layout.screen, cu, cv), pose.eye);
      const depth = dot(p, f);
      expect(Math.abs(dot(p, u)) / depth).toBeLessThanOrEqual(tanV);
      expect(Math.abs(dot(p, r)) / depth).toBeLessThanOrEqual(tanV * aspect);
    }
  });
});

describe('overview and transitions', () => {
  it('starts the overview within the orbit limits, looking at the seating', () => {
    for (const hall of [layout, { ...layout, hall: { widthM: 30, depthM: 40, heightM: 15 } }]) {
      const pose = overviewPose(hall);
      const offset = sub(pose.position, pose.target);
      const distance = Math.sqrt(dot(offset, offset));
      expect(distance).toBeGreaterThanOrEqual(OVERVIEW_LIMITS.minDistance);
      expect(distance).toBeLessThanOrEqual(OVERVIEW_LIMITS.maxDistance);
      const polar = Math.acos(offset.y / distance);
      expect(polar).toBeGreaterThanOrEqual(OVERVIEW_LIMITS.minPolar);
      expect(polar).toBeLessThanOrEqual(OVERVIEW_LIMITS.maxPolar);
      expect(pose.position.z).toBeGreaterThan(pose.target.z); // behind the audience
      expect(pose.target.z).toBeGreaterThan(0);
      expect(pose.target.z).toBeLessThan(hall.hall.depthM);
    }
  });

  it('flies into a seat slowly, back out faster, hops between seats, and cuts for reduced motion', () => {
    expect(transitionKind('overview', 'seat', false)).toBe('flight');
    expect(transitionKind('seat', 'overview', false)).toBe('flight');
    expect(transitionKind('seat', 'seat', false)).toBe('hop');
    expect(transitionKind('overview', 'seat', true)).toBe('cut');
    expect(transitionKind(null, 'seat', false)).toBe('cut');
    expect(transitionDuration('flight', 'seat')).toBe(TRANSITION_MS);
    expect(transitionDuration('flight', 'overview')).toBeLessThan(TRANSITION_MS);
    expect(transitionDuration('hop')).toBeLessThan(transitionDuration('flight', 'overview'));
    expect(transitionDuration('cut')).toBe(0);
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(2)).toBe(1);
    expect(easeInOutCubic(0.1)).toBeLessThan(0.1); // slow start
  });
});

type V = { x: number; y: number; z: number };
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V, b: V): V => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const norm = (a: V): V => {
  const l = Math.sqrt(dot(a, a));
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
