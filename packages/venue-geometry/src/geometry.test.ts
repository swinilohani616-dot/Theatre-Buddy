import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { generateLayout } from './generate.js';
import { FLAT_FLOOR, SIMPLE, spec } from './test-specs.js';
import { findOverlaps, validateLayout } from './validate.js';
import { computeViewMetrics, piecewise, screenPoint, seatEye, viewScore } from './view-metrics.js';

const seat = (layout: ReturnType<typeof generateLayout>, label: string) => {
  const found = layout.seats.find((s) => s.label === label);
  if (!found) throw new Error(`no seat ${label}`);
  return found;
};

describe('generateLayout: straight rows', () => {
  const layout = generateLayout(spec(SIMPLE));

  it('numbers seats left to right across aisles and records segments', () => {
    expect(layout.seats).toHaveLength(6 * 18);
    const rowA = layout.seats.filter((s) => s.rowLabel === 'A');
    expect(rowA.map((s) => s.label)).toEqual(Array.from({ length: 18 }, (_, i) => `A${i + 1}`));
    expect(rowA.map((s) => s.segment)).toEqual([
      ...Array(4).fill(0),
      ...Array(10).fill(1),
      ...Array(4).fill(2),
    ]);
    expect(rowA.map((s) => s.category)).toEqual([
      ...Array(4).fill('REGULAR'),
      ...Array(10).fill('PREMIUM'),
      ...Array(4).fill('REGULAR'),
    ]);
  });

  it('centres rows on the hall axis and leaves the aisle width between blocks', () => {
    expect(seat(layout, 'A1').position.x).toBeCloseTo(-seat(layout, 'A18').position.x, 6);
    // Total width 18 × 0.55 + 2 × 1.2 = 12.3 m, so A1's centre is at −6.15 + 0.275.
    expect(seat(layout, 'A1').position.x).toBeCloseTo(-5.875, 3);
    expect(seat(layout, 'A5').position.x - seat(layout, 'A4').position.x).toBeCloseTo(
      0.55 + 1.2,
      3,
    );
    expect(seat(layout, 'A6').position.x - seat(layout, 'A5').position.x).toBeCloseTo(0.55, 3);
  });

  it('places rows by pitch and raises them by the riser', () => {
    expect(seat(layout, 'A1').position).toMatchObject({ y: 0, z: 4 });
    expect(seat(layout, 'B1').position).toMatchObject({ y: 0.35, z: 5 });
    expect(seat(layout, 'F1').position.y).toBeCloseTo(1.75, 6);
    expect(layout.rows.map((r) => r.sortOrder)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('applies row offsets, unsellable seats and wheelchair widths', () => {
    const custom = generateLayout(
      spec({
        ...SIMPLE,
        sections: [
          {
            ...SIMPLE.sections[0]!,
            rows: [
              {
                label: 'A',
                blocks: [{ seats: 4, category: 'REGULAR' }],
                offsetXM: 0.275,
                unsellableSeats: [2],
              },
              {
                label: 'B',
                blocks: [{ seats: 2, category: 'REGULAR', seatType: 'WHEELCHAIR_SPACE' }],
              },
            ],
          },
        ],
      }),
    );
    expect(seat(custom, 'A1').position.x).toBeCloseTo(-1.1 + 0.275 + 0.275, 3);
    expect(custom.seats.filter((s) => !s.sellable).map((s) => s.label)).toEqual(['A2']);
    expect(seat(custom, 'B1')).toMatchObject({ widthM: 0.9, depthM: 1.2, eyeHeightM: 1.25 });
  });
});

describe('generateLayout: curved rows', () => {
  const R = 20;
  const curved = generateLayout(
    spec({ ...SIMPLE, sections: [{ ...SIMPLE.sections[0]!, curveRadiusM: R }] }),
  );
  const centreZ = 4 - R;

  it('puts every seat of row i on an arc of radius R + i·pitch around one centre', () => {
    for (const s of curved.seats) {
      const rowIndex = 'ABCDEF'.indexOf(s.rowLabel);
      expect(Math.hypot(s.position.x, s.position.z - centreZ)).toBeCloseTo(R + rowIndex, 2);
    }
  });

  it('bends row ends towards the screen and turns them to face it', () => {
    const middle = seat(curved, 'A9');
    const end = seat(curved, 'A18');
    expect(end.position.z).toBeLessThan(middle.position.z);
    expect(end.rotationYDeg).toBeGreaterThan(0); // right side turns towards −x
    expect(seat(curved, 'A1').rotationYDeg).toBeCloseTo(-end.rotationYDeg, 3);
    // Facing direction (−sin θ, −cos θ) points at the centre of curvature.
    const theta = (end.rotationYDeg * Math.PI) / 180;
    const toCentre = { x: -end.position.x, z: centreZ - end.position.z };
    const norm = Math.hypot(toCentre.x, toCentre.z);
    expect(-Math.sin(theta)).toBeCloseTo(toCentre.x / norm, 2);
    expect(-Math.cos(theta)).toBeCloseTo(toCentre.z / norm, 2);
  });
});

describe('validateLayout', () => {
  it('accepts a sensible hall', () => {
    const s = spec(SIMPLE);
    expect(validateLayout(generateLayout(s), s)).toEqual([]);
  });

  it('reports seats outside the walls', () => {
    const s = spec({ ...SIMPLE, hall: { widthM: 11, depthM: 18, heightM: 8 } });
    const issues = validateLayout(generateLayout(s), s);
    expect(issues.map((i) => i.code)).toContain('OUT_OF_BOUNDS');
  });

  it('reports overlapping seats (recliners too close together)', () => {
    const s = spec({
      ...SIMPLE,
      sections: [
        {
          ...SIMPLE.sections[0]!,
          rowPitchM: 0.8,
          rows: ['A', 'B'].map((label) => ({
            label,
            blocks: [{ seats: 4, category: 'RECLINER', seatType: 'RECLINER' as const }],
          })),
        },
      ],
    });
    const issue = validateLayout(generateLayout(s), s).find((i) => i.code === 'OVERLAP');
    expect(issue?.seats).toEqual(expect.arrayContaining(['A1', 'B1']));
  });

  it('reports seats standing inside a pillar', () => {
    const s = spec({
      ...SIMPLE,
      elements: [{ type: 'PILLAR', box: { x: 0, y: 0, z: 6, w: 0.6, h: 8, d: 0.6 } }],
    });
    const issue = validateLayout(generateLayout(s), s).find((i) => i.message.includes('pillar'));
    expect(issue?.seats).toEqual(expect.arrayContaining(['C9', 'C10']));
  });

  it('reports seats too close to the screen, too near the ceiling, and bad unsellable numbers', () => {
    const s = spec({
      ...SIMPLE,
      hall: { widthM: 16, depthM: 18, heightM: 3 },
      sections: [
        {
          ...SIMPLE.sections[0]!,
          rows: [{ label: 'A', blocks: [{ seats: 4, category: 'REGULAR' }], unsellableSeats: [9] }],
        },
      ],
    });
    const layout = generateLayout(s);
    layout.seats[0]!.position.z = 1.0;
    layout.seats[1]!.position.y = 2.0;
    const codes = validateLayout(layout, s).map((i) => i.code);
    expect(codes).toEqual(
      expect.arrayContaining(['TOO_CLOSE_TO_SCREEN', 'ABOVE_CEILING', 'UNKNOWN_UNSELLABLE_SEAT']),
    );
  });

  it('refuses a layout with nothing to sell', () => {
    const s = spec({
      ...SIMPLE,
      sections: [
        {
          ...SIMPLE.sections[0]!,
          rows: [
            { label: 'A', blocks: [{ seats: 2, category: 'REGULAR' }], unsellableSeats: [1, 2] },
          ],
        },
      ],
    });
    expect(validateLayout(generateLayout(s), s).map((i) => i.code)).toContain('NO_SELLABLE_SEATS');
  });

  // Exact values from fast-check's counterexample: B21 sits at 33° and its corner meets A17.
  it('catches a tightly curved wide row bending into the row in front (found by fast-check)', () => {
    const s = spec({
      hall: { widthM: 40, depthM: 20, heightM: 10 },
      screen: { widthM: 10, heightM: 4, bottomElevationM: 1 },
      sections: [
        {
          code: 'S0',
          name: 'Front',
          firstRowDistanceM: 4,
          rowPitchM: 0.9,
          seatWidthM: 0.6175624999999998,
          rows: [
            { label: 'A', blocks: [1, 6, 10].map((seats) => ({ seats, category: 'REGULAR' })) },
          ],
        },
        {
          code: 'S1',
          name: 'Curved',
          firstRowDistanceM: 6.4,
          rowPitchM: 0.9,
          seatWidthM: 0.5631307133691056,
          curveRadiusM: 12,
          rows: [
            { label: 'B', blocks: [9, 8, 4].map((seats) => ({ seats, category: 'REGULAR' })) },
          ],
        },
      ],
    });
    const issue = validateLayout(generateLayout(s), s).find((i) => i.code === 'OVERLAP');
    expect(issue?.seats).toEqual(expect.arrayContaining(['A17', 'B21']));
  });

  it('lets balcony seats sit above main-floor seats without counting as overlap', () => {
    const s = spec({
      ...SIMPLE,
      sections: [
        SIMPLE.sections[0]!,
        {
          ...SIMPLE.sections[0]!,
          code: 'BALCONY',
          name: 'Balcony',
          floorLevel: 1,
          startElevationM: 3,
          riserM: 0.4,
          rows: [{ label: 'P', blocks: [{ seats: 18, category: 'PREMIUM' }] }],
        },
      ],
    });
    expect(findOverlaps(generateLayout(s).seats)).toEqual([]);
  });
});

describe('view metrics', () => {
  const layout = generateLayout(spec(SIMPLE));
  const metrics = computeViewMetrics(layout);
  const m = (label: string) => metrics[layout.seats.findIndex((s) => s.label === label)]!;

  it('matches hand-computed geometry for a seat on the centre line', () => {
    // Centre seats A9/A10 straddle x = 0; use the exact eye to recompute the angle independently.
    const s = seat(layout, 'A9');
    const eye = seatEye(s);
    const left = screenPoint(layout.screen, -0.5, 0.5);
    const a = { x: left.x - eye.x, y: left.y - eye.y, z: left.z - eye.z };
    const b = { x: -left.x - eye.x, y: left.y - eye.y, z: left.z - eye.z };
    const expected =
      (Math.acos(
        (a.x * b.x + a.y * b.y + a.z * b.z) /
          (Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z)),
      ) *
        180) /
      Math.PI;
    expect(m('A9').horizontalViewingAngleDeg).toBeCloseTo(expected, 1);
    expect(eye).toEqual({ x: s.position.x, y: 1.15, z: 4.1 });
    expect(m('A9').offAxisDeg).toBeLessThan(5);
  });

  it('front rows see a wider picture but strain the neck; back rows the opposite', () => {
    expect(m('A9').horizontalViewingAngleDeg).toBeGreaterThan(m('F9').horizontalViewingAngleDeg);
    expect(m('A9').verticalAngleToTopDeg).toBeGreaterThan(m('F9').verticalAngleToTopDeg);
    expect(m('A9').distanceM).toBeLessThan(m('F9').distanceM);
  });

  it('side seats are off-axis', () => {
    expect(m('C1').offAxisDeg).toBeGreaterThan(m('C9').offAxisDeg + 20);
  });

  it('a raked floor keeps the view clear; a flat floor does not', () => {
    expect(m('A9').obstruction).toBe(0); // nobody in front
    expect(m('F9').obstruction).toBe(0);
    const flat = generateLayout(spec(FLAT_FLOOR));
    const flatMetrics = computeViewMetrics(flat);
    const f9 = flatMetrics[flat.seats.findIndex((s) => s.label === 'F9')]!;
    expect(f9.obstruction).toBeGreaterThan(0.1);
  });

  it('a pillar between seat and screen blocks part of the picture', () => {
    const withPillar = spec({
      ...SIMPLE,
      elements: [{ type: 'PILLAR', box: { x: -3.5, y: 0, z: 3, w: 0.6, h: 8, d: 0.6 } }],
    });
    const pillared = generateLayout(withPillar);
    const metricsWithPillar = computeViewMetrics(pillared);
    const index = pillared.seats.findIndex((s) => s.label === 'D3');
    expect(metricsWithPillar[index]!.obstruction).toBeGreaterThan(0.05);
    expect(viewScore(metricsWithPillar[index]!)).toBeLessThan(viewScore(m('D3')));
  });

  it('scores the middle of the hall above a front corner', () => {
    expect(viewScore(m('D9'))).toBeGreaterThan(viewScore(m('A1')));
    for (const value of metrics) {
      const score = viewScore(value);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it('interpolates scoring curves and clamps at the ends', () => {
    const curve: [number, number][] = [
      [0, 0],
      [10, 1],
    ];
    expect(piecewise(curve, -5)).toBe(0);
    expect(piecewise(curve, 5)).toBe(0.5);
    expect(piecewise(curve, 50)).toBe(1);
  });
});

describe('properties (random halls)', () => {
  const rowLabels = 'ABCDEFGHJKLMNPQRSTUVWXYZ'.split('');
  const sectionArb = fc.record({
    rows: fc.array(
      fc.record({
        blocks: fc.array(fc.record({ seats: fc.integer({ min: 1, max: 12 }) }), {
          minLength: 1,
          maxLength: 3,
        }),
        offsetXM: fc.double({ min: -0.3, max: 0.3, noNaN: true }),
      }),
      { minLength: 1, maxLength: 6 },
    ),
    seatWidthM: fc.double({ min: 0.5, max: 0.7, noNaN: true }),
    rowPitchM: fc.double({ min: 0.9, max: 1.6, noNaN: true }),
    riserM: fc.double({ min: 0, max: 0.4, noNaN: true }),
    curveRadiusM: fc.option(fc.double({ min: 12, max: 60, noNaN: true }), { nil: null }),
  });

  it('never overlaps seats, keeps labels unique and orders seats left to right', () => {
    fc.assert(
      fc.property(fc.array(sectionArb, { minLength: 1, maxLength: 3 }), (sections) => {
        let label = 0;
        let distance = 4;
        const built = sections.map((section, i) => {
          // A curved row's ends bend towards the screen by its sagitta R(1 − cos(s/R)), where
          // s is half the arc length. Leave that much extra room in front of a curved section,
          // or it genuinely collides with the section ahead (fast-check found this case).
          if (section.curveRadiusM !== null) {
            const widest = Math.max(
              ...section.rows.map(
                (r) =>
                  r.blocks.reduce((n, b) => n + b.seats, 0) * section.seatWidthM +
                  (r.blocks.length - 1) * 1.2,
              ),
            );
            const halfArc = widest / 2 + 0.6;
            distance +=
              section.curveRadiusM *
              (1 - Math.cos(Math.min(halfArc / section.curveRadiusM, Math.PI / 2)));
          }
          const result = {
            code: `S${i}`,
            name: `Section ${i}`,
            firstRowDistanceM: distance,
            rowPitchM: section.rowPitchM,
            seatWidthM: section.seatWidthM,
            riserM: section.riserM,
            curveRadiusM: section.curveRadiusM,
            rows: section.rows.map((r) => ({
              label: rowLabels[label++]!,
              offsetXM: r.offsetXM,
              blocks: r.blocks.map((b) => ({ seats: b.seats, category: 'REGULAR' })),
            })),
          };
          distance += section.rows.length * section.rowPitchM + 1.5; // gap between sections
          return result;
        });
        const s = spec({
          hall: { widthM: 100, depthM: distance + 5, heightM: 30 },
          screen: { widthM: 10, heightM: 4, bottomElevationM: 1 },
          sections: built,
        });
        const layout = generateLayout(s);

        expect(findOverlaps(layout.seats)).toEqual([]);
        expect(new Set(layout.seats.map((x) => x.label)).size).toBe(layout.seats.length);
        const expectedCount = built
          .flatMap((sec) => sec.rows)
          .flatMap((r) => r.blocks)
          .reduce((n, b) => n + b.seats, 0);
        expect(layout.seats).toHaveLength(expectedCount);
        for (const r of layout.rows) {
          const xs = layout.seats.filter((x) => x.rowLabel === r.label).map((x) => x.position.x);
          expect(xs).toEqual([...xs].sort((a, b) => a - b));
        }
      }),
      { numRuns: 1000 },
    );
  });
});

describe('performance', () => {
  it('computes view metrics for a 3,000-seat hall quickly (measured ~80 ms)', () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const rows = Array.from({ length: 40 }, (_, i) => ({
      label: i < 26 ? letters[i]! : `A${letters[i - 26]!}`,
      blocks: [25, 25, 25].map((seats) => ({ seats, category: 'REGULAR' })),
    }));
    const layout = generateLayout(
      spec({
        hall: { widthM: 60, depthM: 70, heightM: 30 },
        screen: { widthM: 22, heightM: 9, bottomElevationM: 1 },
        sections: [
          {
            code: 'M',
            name: 'Main',
            firstRowDistanceM: 6,
            rowPitchM: 1,
            seatWidthM: 0.55,
            riserM: 0.3,
            curveRadiusM: 40,
            rows,
          },
        ],
      }),
    );
    expect(layout.seats).toHaveLength(3000);
    const started = performance.now();
    computeViewMetrics(layout);
    expect(performance.now() - started).toBeLessThan(1500); // generous for slow CI machines
  });
});
