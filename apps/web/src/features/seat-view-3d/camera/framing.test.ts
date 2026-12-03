import { describe, expect, it } from 'vitest';
import { makeLayout } from '../../../test/layout-fixture';
import { keyAction, LOOK_STEP } from '../interaction/keyboard';
import { SEAT_FOV_DEG } from './constraints';
import { arcPoint, fitDistance, framingPoints, overviewAngles } from './framing';
import { overviewMaxDistance, overviewPose } from './seatCamera';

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

/** Projects a point into normalised device coordinates for a camera looking at `target`. */
function project(camera: V, target: V, aspect: number, p: V) {
  const f = norm(sub(target, camera));
  const r = norm(cross(f, { x: 0, y: 1, z: 0 }));
  const u = cross(r, f);
  const d = sub(p, camera);
  const depth = dot(d, f);
  const tanV = Math.tan((SEAT_FOV_DEG * Math.PI) / 360);
  return { x: dot(d, r) / depth / (tanV * aspect), y: dot(d, u) / depth / tanV, depth };
}

const layout = makeLayout();
const wide = { ...layout, hall: { ...layout.hall, widthM: 30 } };

describe('overview framing', () => {
  it.each([
    ['desktop', 16 / 9],
    ['square', 1],
    ['portrait phone', 0.55],
    ['narrow portrait', 0.45],
  ])('keeps the whole screen and seating in frame on a %s viewport', (_, aspect) => {
    for (const hall of [layout, wide]) {
      const pose = overviewPose(hall, aspect);
      for (const point of framingPoints(hall)) {
        const p = project(pose.position, pose.target, aspect, point);
        expect(p.depth).toBeGreaterThan(0);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
      }
      expect(overviewMaxDistance(pose)).toBeGreaterThanOrEqual(
        Math.hypot(...Object.values(sub(pose.position, pose.target))),
      );
    }
  });

  it('pulls back further and looks down more steeply in portrait', () => {
    const distance = (aspect: number) => {
      const pose = overviewPose(layout, aspect);
      return Math.hypot(...Object.values(sub(pose.position, pose.target)));
    };
    expect(distance(0.5)).toBeGreaterThan(distance(16 / 9));
    expect(overviewAngles(0.5).polar).toBeLessThan(overviewAngles(16 / 9).polar);
  });

  it('fits tightly: at least one point touches the edge of the frame', () => {
    const points = framingPoints(layout);
    const target = { x: 0, y: 1, z: 6 };
    const direction = norm({ x: 0.2, y: 0.6, z: 0.8 });
    const d = fitDistance(points, target, direction, SEAT_FOV_DEG, 1.5, 1);
    const camera = {
      x: target.x + d * direction.x,
      y: target.y + d * direction.y,
      z: target.z + d * direction.z,
    };
    const extent = Math.max(
      ...points.map((p) => {
        const q = project(camera, target, 1.5, p);
        return Math.max(Math.abs(q.x), Math.abs(q.y));
      }),
    );
    expect(extent).toBeCloseTo(1, 6);
  });

  it('flies on an arc that starts and ends exactly at the two poses', () => {
    const a = { x: 0, y: 20, z: 30 };
    const b = { x: 1, y: 2, z: 8 };
    const out = { x: 0, y: 0, z: 0 };
    expect(arcPoint(a, b, 0, 3, out)).toEqual(a);
    expect(arcPoint(a, b, 1, 3, { ...out })).toEqual(b);
    // Half way it is lifted above the straight line by half the lift (quadratic Bézier).
    expect(arcPoint(a, b, 0.5, 4, out).y).toBeCloseTo((a.y + b.y) / 2 + 2, 10);
  });
});

describe('keyboard', () => {
  it('turns the view from a seat and orbits the overview with the arrow keys', () => {
    expect(keyAction('ArrowLeft', 'seat')).toEqual({ kind: 'look', yaw: LOOK_STEP, pitch: 0 });
    expect(keyAction('ArrowUp', 'seat')).toEqual({ kind: 'look', yaw: 0, pitch: LOOK_STEP });
    expect(keyAction('ArrowRight', 'overview')?.kind).toBe('orbit');
  });

  it('zooms the overview but only fits the screen from a seat (never zooms in)', () => {
    expect(keyAction('+', 'overview')).toEqual({ kind: 'zoom', direction: 1 });
    expect(keyAction('-', 'overview')).toEqual({ kind: 'zoom', direction: -1 });
    expect(keyAction('-', 'seat')).toEqual({ kind: 'fit', on: true });
    expect(keyAction('=', 'seat')).toEqual({ kind: 'fit', on: false });
  });

  it('leaves other keys (Page Up / Page Down change seat in the viewer) alone', () => {
    expect(keyAction('PageUp', 'seat')).toBeNull();
    expect(keyAction('a', 'overview')).toBeNull();
  });
});
