import { seatEye } from '@theatre-buddy/venue-geometry';
import { describe, expect, it } from 'vitest';
import { makeLayout } from '../../../test/layout-fixture';
import {
  insideHall,
  seatApproachPoints,
  seatBack,
  seatDeparturePoints,
  seatHopPoints,
  topDownPose,
} from './flightPath';
import { overviewPose, seatCameraPose } from './seatCamera';

const layout = makeLayout();
const { hall } = layout;
const seat = (label: string) => layout.seats.find((s) => s.label === label)!;
const inside = (p: { x: number; y: number; z: number }) =>
  Math.abs(p.x) <= hall.widthM / 2 &&
  p.y >= 0 &&
  p.y <= hall.heightM &&
  p.z >= 0 &&
  p.z <= hall.depthM;

describe('cinematic flight paths', () => {
  it('opens on an elevated, nearly top-down view of the whole hall', () => {
    const top = topDownPose(layout);
    const oblique = overviewPose(layout);
    // Higher and steeper than the overview: it looks almost straight down.
    const pitch = (pose: typeof top) =>
      Math.atan2(pose.position.y - pose.target.y, Math.abs(pose.position.z - pose.target.z));
    expect(top.position.y).toBeGreaterThan(hall.heightM);
    expect(pitch(top)).toBeGreaterThan(pitch(oblique));
    expect(pitch(top)).toBeGreaterThan((70 * Math.PI) / 180);
  });

  it('ends every approach exactly at that seat’s own eye, from behind the seat', () => {
    const start = topDownPose(layout).position;
    for (const label of ['A2', 'B1', 'B5', 'C9', 'C12']) {
      const s = seat(label);
      const pose = seatCameraPose(layout, s);
      if (!pose.ok) throw new Error(pose.reason);
      const rotation = (s.rotationYDeg * Math.PI) / 180;
      const points = seatApproachPoints(start, pose.eye, rotation, hall);
      expect(points[0]).toEqual(start);
      expect(points[points.length - 1]).toEqual(seatEye(s));
      // Every point but the first (which may be above the roof) is inside the hall.
      for (const p of points.slice(2)) expect(inside(p)).toBe(true);
      // The last waypoint before the eye is behind and above it, along the seat's own back.
      const before = points[points.length - 2]!;
      const back = seatBack(rotation);
      const along = (before.x - pose.eye.x) * back.x + (before.z - pose.eye.z) * back.z;
      expect(along).toBeGreaterThan(0.5);
      expect(before.y).toBeGreaterThan(pose.eye.y);
    }
  });

  it('turns the approach with a seat that is turned towards the screen', () => {
    const eye = { x: 3, y: 1.5, z: 6 };
    const straight = seatApproachPoints({ x: 0, y: 20, z: 5 }, eye, 0, hall);
    const turned = seatApproachPoints({ x: 0, y: 20, z: 5 }, eye, 0.3, hall);
    const penultimate = (points: typeof straight) => points[points.length - 2]!;
    // A seat turned by +θ faces towards −x, so "behind it" moves towards +x.
    expect(penultimate(turned).x).toBeGreaterThan(penultimate(straight).x);
    expect(seatBack(0)).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('rises out of a seat, hops between seats and never leaves the hall', () => {
    const b5 = seatEye(seat('B5'));
    const c9 = seatEye(seat('C9'));
    const out = seatDeparturePoints(b5, overviewPose(layout).position, 0, hall);
    expect(out[0]).toEqual(b5);
    expect(out[1]!.y).toBeGreaterThan(b5.y);
    const hop = seatHopPoints(b5, c9, hall);
    expect(hop[0]).toEqual(b5);
    expect(hop[hop.length - 1]).toEqual(c9);
    expect(hop[1]!.y).toBeGreaterThan(Math.max(b5.y, c9.y));
    expect(inside(hop[1]!)).toBe(true);
    expect(insideHall({ x: 99, y: -1, z: 99 }, hall, 0.4)).toEqual({
      x: hall.widthM / 2 - 0.4,
      y: 0.4,
      z: hall.depthM - 0.4,
    });
  });
});
