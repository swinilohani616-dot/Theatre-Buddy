import type { Layout, LayoutSpecInput } from '@theatre-buddy/contracts';
import { screenPoint } from '@theatre-buddy/venue-geometry';
import { describe, expect, it } from 'vitest';
import { makeLayout, makeSeatMap, PRICES, SMALL_HALL } from '../../../test/layout-fixture';
import { buildSeatModel } from '../../seat-map/model';
import { buildRiserSteps, riserTriangles, SLAB_THICKNESS_M } from './riser-steps';
import { buildSceneData, elementBoxes } from './scene-data';
import { screenMesh } from './screen-geometry';
import { mix, SEAT_3D, seatColour, seatGlow, STAGE } from './palette';
import { buildSeatInstances, SEAT_WIDTH_FILL } from './seat-instances';

/** A curved, raked hall with a curved screen, a recliner row, a pillar and a balcony. */
const CURVED_HALL: LayoutSpecInput = {
  hall: { widthM: 20, depthM: 22, heightM: 12 },
  screen: { type: 'CURVED', widthM: 14, heightM: 6, bottomElevationM: 1, curvatureRadiusM: 30 },
  sections: [
    {
      code: 'STALLS',
      name: 'Stalls',
      firstRowDistanceM: 5,
      rowPitchM: 1,
      seatWidthM: 0.55,
      riserM: 0.3,
      curveRadiusM: 25,
      rows: ['A', 'B', 'C', 'D'].map((label) => ({
        label,
        blocks: [
          { seats: 4, category: 'REGULAR' },
          { seats: 10, category: 'PREMIUM' },
          { seats: 4, category: 'REGULAR' },
        ],
      })),
    },
    {
      code: 'LOUNGE',
      name: 'Lounge',
      firstRowDistanceM: 10,
      rowPitchM: 1.8,
      seatWidthM: 0.9,
      startElevationM: 1.6,
      riserM: 0.4,
      rows: [{ label: 'E', blocks: [{ seats: 8, category: 'PREMIUM', seatType: 'RECLINER' }] }],
    },
    {
      code: 'BALCONY',
      name: 'Balcony',
      floorLevel: 1,
      firstRowDistanceM: 14,
      rowPitchM: 1,
      seatWidthM: 0.55,
      startElevationM: 4,
      riserM: 0.4,
      rows: ['F', 'G'].map((label) => ({
        label,
        blocks: [{ seats: 12, category: 'PREMIUM' }],
      })),
    },
  ],
  elements: [{ type: 'PILLAR', box: { x: -5, y: 0, z: 7.5, w: 0.4, h: 4, d: 0.4 } }],
};

const curved = makeLayout(CURVED_HALL);
const small = makeLayout(SMALL_HALL);
const deg = (radians: number) => (radians * 180) / Math.PI;

describe('seat instances', () => {
  it('places every instance exactly at its seat position and rotation', () => {
    const instances = buildSeatInstances(curved);
    expect(instances.rejected).toEqual([]);
    expect(instances.index.size).toBe(curved.seats.length);
    for (const seat of curved.seats) {
      const where = instances.index.get(seat.id)!;
      const group = instances.groups.find((g) => g.kind === where.kind)!;
      expect(group.seatIds[where.instance]).toBe(seat.id);
      const transform = group.transforms[where.instance]!;
      expect(transform.position).toEqual(seat.position);
      expect(deg(transform.rotationY)).toBeCloseTo(seat.rotationYDeg, 10);
      expect(transform.scale).toEqual({
        x: seat.widthM * SEAT_WIDTH_FILL,
        y: 1,
        z: seat.depthM,
      });
    }
    // Curved rows really are rotated, and the two ends of a row turn opposite ways.
    const rowA = curved.seats.filter((s) => s.rowId === 'row-A');
    expect(rowA[0]!.rotationYDeg).toBeLessThan(-1);
    expect(rowA[rowA.length - 1]!.rotationYDeg).toBeGreaterThan(1);
  });

  it('uses one mesh per seat model', () => {
    const instances = buildSeatInstances(curved);
    expect(instances.groups.map((g) => [g.kind, g.seatIds.length])).toEqual([
      ['standard', 4 * 18 + 2 * 12],
      ['recliner', 8],
    ]);
    const wheelchairs = buildSeatInstances(small).groups.find((g) => g.kind === 'wheelchair');
    expect(wheelchairs?.seatIds).toEqual(['seat-A1', 'seat-A8']);
  });

  it('projects to the same top-down positions as the 2D map', () => {
    const model = buildSeatModel(curved, makeSeatMap(curved), PRICES);
    const instances = buildSeatInstances(curved);
    for (const seat of model.seats) {
      const where = instances.index.get(seat.id)!;
      const t = instances.groups.find((g) => g.kind === where.kind)!.transforms[where.instance]!;
      expect([t.position.x, t.position.z]).toEqual([seat.x, seat.z]);
    }
  });

  it('rejects seats with unusable geometry instead of drawing them', () => {
    const broken: Layout = {
      ...small,
      seats: small.seats.map((s) =>
        s.label === 'B2'
          ? { ...s, position: { ...s.position, x: Number.NaN } }
          : s.label === 'B3'
            ? { ...s, position: { ...s.position, z: 99 } }
            : s.label === 'B4'
              ? { ...s, rotationYDeg: Number.POSITIVE_INFINITY }
              : s.label === 'B5'
                ? { ...s, widthM: 0 }
                : s,
      ),
    };
    const instances = buildSeatInstances(broken);
    expect(instances.rejected).toEqual([
      { seatId: 'seat-B2', label: 'B2', reason: 'non-finite coordinates' },
      { seatId: 'seat-B3', label: 'B3', reason: 'outside the hall' },
      { seatId: 'seat-B4', label: 'B4', reason: 'non-finite coordinates' },
      { seatId: 'seat-B5', label: 'B5', reason: 'zero size' },
    ]);
    expect(instances.index.has('seat-B2')).toBe(false);
    expect(instances.index.size).toBe(small.seats.length - 4);
  });

  it('colours seats from the same states as the 2D map: charcoal, grey and your blue', () => {
    // Available seats are dark charcoal, faintly tinted by their category.
    const available = seatColour('A', STAGE.velvet, false);
    expect(available).toBe(mix(SEAT_3D.available, STAGE.velvet, 0.14));
    expect(available).not.toBe(seatColour('A', STAGE.lagoon, false));
    // Your seats (selected, or reserved for you) are electric blue and glow.
    expect(seatColour('A', STAGE.velvet, true)).toBe('#4C7DFF');
    expect(seatColour('M', STAGE.velvet, false)).toBe('#4C7DFF');
    expect(seatGlow('M', false)).toBeGreaterThan(0);
    expect(seatGlow('A', true)).toBeGreaterThan(0);
    expect(seatGlow('A', false)).toBe(0);
    expect(seatGlow('B', false)).toBe(0);
    // Booked and unsellable seats are a muted grey, lighter than the charcoal; held between.
    expect(seatColour('B', STAGE.velvet, false)).toBe(SEAT_3D.booked);
    expect(seatColour('X', STAGE.velvet, false)).toBe(SEAT_3D.booked);
    const grey = (hex: string) => Number.parseInt(hex.slice(1, 3), 16);
    const held = seatColour('H', STAGE.velvet, false);
    expect(grey(held)).toBeGreaterThan(grey(SEAT_3D.available));
    expect(grey(SEAT_3D.booked)).toBeGreaterThan(grey(held));
  });
});

describe('risers', () => {
  it('builds one step per raised row, at the row elevation, tiling the floor between rows', () => {
    const steps = buildRiserSteps(small);
    // Row A is on the flat floor; B and C stand on steps.
    expect(steps.map((s) => [s.label, s.topY, s.bottomY])).toEqual([
      ['B', 0.3, 0],
      ['C', 0.6, 0],
    ]);
    const [b, c] = steps;
    for (const point of b!.profile) {
      expect(point.front).toBeCloseTo(4.5, 10); // halfway between rows A (z 4) and B (z 5)
      expect(point.back).toBeCloseTo(5.5, 10);
    }
    expect(c!.profile[0]!.front).toBeCloseTo(5.5, 10);
    expect(c!.profile[0]!.back).toBeCloseTo(6.5, 10);
    // The stalls run wall to wall.
    expect(b!.profile[0]!.x).toBe(-6);
    expect(b!.profile[b!.profile.length - 1]!.x).toBe(6);
  });

  it('curves steps along curved rows and makes balconies slabs', () => {
    const steps = buildRiserSteps(curved);
    const rowB = steps.find((s) => s.label === 'B')!;
    expect(rowB.profile.length).toBeGreaterThan(2);
    const middle = rowB.profile.reduce((best, p) => (Math.abs(p.x) < Math.abs(best.x) ? p : best));
    const edge = rowB.profile[0]!;
    expect(edge.front).toBeLessThan(middle.front); // the ends bend towards the screen
    // Every seat of the row stands inside its step.
    for (const seat of curved.seats.filter((s) => s.rowId === 'row-B')) {
      const at = rowB.profile.reduce((best, p) =>
        Math.abs(p.x - seat.position.x) < Math.abs(best.x - seat.position.x) ? p : best,
      );
      expect(seat.position.z).toBeGreaterThan(at.front - 0.1);
      expect(seat.position.z).toBeLessThan(at.back + 0.1);
    }

    const balcony = steps.filter((s) => s.floorLevel === 1);
    expect(balcony.map((s) => s.label)).toEqual(['F', 'G']);
    for (const step of balcony) {
      expect(step.topY - step.bottomY).toBeCloseTo(SLAB_THICKNESS_M, 10);
    }
    // The upper floor is only as wide as its seats plus a margin.
    expect(balcony[0]!.profile[0]!.x).toBeGreaterThan(-10);
  });

  it('emits outward-facing triangles: the top of a step faces up', () => {
    const steps = buildRiserSteps(small);
    const triangles = riserTriangles(steps);
    expect(triangles.length % 9).toBe(0);
    const v = (i: number) => [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!] as const;
    const [a, b, c] = [v(0), v(3), v(6)];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normalY = ab[2]! * ac[0]! - ab[0]! * ac[2]!;
    expect(a[1]).toBeCloseTo(0.3, 6);
    expect(normalY).toBeGreaterThan(0);
  });
});

describe('screen geometry', () => {
  it('is a single quad for a flat screen', () => {
    const mesh = screenMesh(small.screen);
    expect(mesh.columns).toBe(1);
    expect(Array.from(mesh.positions)).toEqual([-4, 1, 0, 4, 1, 0, -4, 4.5, 0, 4, 4.5, 0]);
    expect(mesh.indices).toEqual([0, 1, 3, 0, 3, 2]);
  });

  it('follows the curve the view metrics sample', () => {
    const mesh = screenMesh(curved.screen, 16);
    expect(mesh.columns).toBe(16);
    expect(mesh.positions.length).toBe(2 * 17 * 3);
    for (let i = 0; i <= 16; i++) {
      const expected = screenPoint(curved.screen, i / 16 - 0.5, 0);
      expect(mesh.positions[i * 3]).toBeCloseTo(expected.x, 5);
      expect(mesh.positions[i * 3 + 2]).toBeCloseTo(expected.z, 5);
    }
    // The edges bow towards the audience by R(1 − cos(W / 2R)); the centre stays on z = 0.
    const radius = 30;
    expect(mesh.positions[2]).toBeCloseTo(radius * (1 - Math.cos(7 / radius)), 5);
    expect(mesh.positions[8 * 3 + 2]).toBeCloseTo(0, 6);
    // Triangles face the audience (+z).
    const [i0, i1, i2] = mesh.indices as [number, number, number];
    const p = (i: number) => [
      mesh.positions[i * 3]!,
      mesh.positions[i * 3 + 1]!,
      mesh.positions[i * 3 + 2]!,
    ];
    const [a, b, c] = [p(i0), p(i1), p(i2)];
    const normalZ = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
    expect(normalZ).toBeGreaterThan(0);
  });
});

describe('scene data', () => {
  it('turns element boxes (floor-based) into centred boxes', () => {
    expect(elementBoxes(curved)).toEqual([
      { type: 'PILLAR', centre: { x: -5, y: 2, z: 7.5 }, size: { x: 0.4, y: 4, z: 0.4 } },
    ]);
  });

  it('refuses a hall with invalid dimensions', () => {
    const result = buildSceneData({ ...small, hall: { ...small.hall, depthM: Number.NaN } });
    expect(result).toEqual({ ok: false, reason: "This hall's dimensions are missing or invalid." });
    const screen = buildSceneData({ ...small, screen: { ...small.screen, widthM: -1 } });
    expect(screen.ok).toBe(false);
  });

  it('places one head per drawable seat, above the eye', () => {
    const result = buildSceneData(small);
    if (!result.ok) throw new Error(result.reason);
    expect(result.data.heads).toHaveLength(small.seats.length);
    const b5 = small.seats.find((s) => s.label === 'B5')!;
    const head = result.data.heads.find((h) => h.seatId === b5.id)!;
    expect(head.centre.y).toBeCloseTo(b5.position.y + b5.eyeHeightM + 0.08, 10);
  });
});
