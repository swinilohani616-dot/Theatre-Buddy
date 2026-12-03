import { formatMoney } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { makeLayout, makeSeatMap, PRICES } from '../../test/layout-fixture';
import { buildSeatModel, describeSeat } from './model';
import {
  adjacentGroups,
  groupLabel,
  neighbour,
  pruneUnavailable,
  summarize,
  toggleSeat,
} from './selection';
import {
  categoryTones as sceneTones,
  TONE_HEX as SCENE_TONE_HEX,
} from '../seat-view-3d/scene/palette';
import { categoryTones, TONE_HEX } from './seat-tones';
import { contrastRatio, formatShortPrice, stageOutline } from './stage-colours';
import { clampView, ensureVisible, MAX_ZOOM, zoomAt, zoomLevel, type ViewBox } from './viewport';

const layout = makeLayout();
const model = (overrides = {}) => buildSeatModel(layout, makeSeatMap(layout, overrides), PRICES);
const seat = (m: ReturnType<typeof model>, label: string) =>
  m.seats.find((s) => s.label === label)!;

describe('buildSeatModel', () => {
  it('combines geometry, live state and prices', () => {
    const m = model({ B5: 'B', B6: 'H', C1: 'X' });
    expect(m.seats).toHaveLength(8 + 12 + 12);
    expect([
      seat(m, 'B5').state,
      seat(m, 'B6').state,
      seat(m, 'C1').state,
      seat(m, 'B4').state,
    ]).toEqual(['B', 'H', 'X', 'A']);
    expect(seat(m, 'B5').price).toEqual({ amountMinor: 35000, currency: 'INR' });
    expect(seat(m, 'B1')).toMatchObject({ categoryName: 'Regular', rowLabel: 'B', number: 1 });
    expect(m.rows.map((r) => r.label)).toEqual(['A', 'B', 'C']);
  });

  it('never offers seats missing from the inventory or without a price', () => {
    const map = makeSeatMap(layout);
    map.seats = map.seats.filter(([id]) => id !== 'seat-C2');
    const m = buildSeatModel(layout, map, PRICES.slice(0, 1)); // premium has no price
    expect(seat(m, 'C2').state).toBe('X');
    expect(seat(m, 'B5').state).toBe('X');
    expect(buildSeatModel(layout, undefined, PRICES).seats.every((s) => s.state === 'X')).toBe(
      true,
    );
  });

  it('includes the screen in the plan bounds', () => {
    const m = model();
    expect(m.bounds.minZ).toBe(0);
    expect(m.bounds.minX).toBeLessThanOrEqual(-4);
    expect(m.bounds.maxX).toBeGreaterThanOrEqual(4);
  });

  it('groups rows into price-class bands and opens a gap for their headings', () => {
    const plain = model();
    const spaced = buildSeatModel(layout, makeSeatMap(layout), PRICES, undefined, {
      priceClassGapM: 1,
    });
    // Row A is all Regular; rows B and C tie 6–6, so the dearer Premium leads the heading.
    expect(spaced.priceClasses.map((band) => band.rowIds)).toEqual([['row-A'], ['row-B', 'row-C']]);
    expect(spaced.priceClasses[1]!.classes.map((c) => [c.name, c.seats])).toEqual([
      ['Premium', 12],
      ['Regular', 12],
    ]);
    // Only the 2D plan moves: the band behind the first is pushed back by the gap.
    expect(seat(spaced, 'A1').planZ).toBeCloseTo(seat(plain, 'A1').planZ, 6);
    expect(seat(spaced, 'B1').planZ).toBeCloseTo(seat(plain, 'B1').planZ + 1, 6);
    expect(seat(spaced, 'B1').z).toBe(seat(plain, 'B1').z);
    // Each heading sits behind its band's back row, before the next band starts.
    const [front, back] = spaced.priceClasses;
    expect(front!.headingZ).toBeGreaterThan(seat(spaced, 'A1').planZ);
    expect(front!.headingZ).toBeLessThan(seat(spaced, 'B1').planZ);
    expect(back!.headingZ).toBeGreaterThan(seat(spaced, 'C1').planZ);
    expect(spaced.bounds.maxZ).toBeGreaterThan(back!.headingZ);
    // Without the option, nothing moves.
    expect(plain.priceClasses).toHaveLength(2);
  });

  it('describes seats for screen readers', () => {
    const m = model({ B6: 'B' });
    expect(describeSeat(seat(m, 'B5'), false, formatMoney)).toBe(
      'Row B, seat 5, Premium, ₹350.00, available',
    );
    expect(describeSeat(seat(m, 'B6'), false, formatMoney)).toBe('Row B, seat 6, Premium, booked');
    expect(describeSeat(seat(m, 'A1'), true, formatMoney)).toBe(
      'Row A, seat 1, Regular, wheelchair space, ₹200.00, selected',
    );
  });
});

describe('selection rules', () => {
  it('toggles available seats and refuses unavailable ones', () => {
    const m = model({ B6: 'B' });
    const first = toggleSeat([], seat(m, 'B5'));
    expect(first).toEqual({ ok: true, selected: ['seat-B5'] });
    expect(toggleSeat(['seat-B5'], seat(m, 'B5'))).toEqual({ ok: true, selected: [] });
    expect(toggleSeat([], seat(m, 'B6'))).toMatchObject({ ok: false, reason: 'UNAVAILABLE' });
  });

  it('enforces the per-booking limit', () => {
    const m = model();
    const result = toggleSeat(['a', 'b'], seat(m, 'B5'), 2);
    expect(result).toMatchObject({
      ok: false,
      reason: 'LIMIT',
      message: 'You can choose up to 2 seats in one booking.',
    });
  });

  it('drops seats someone else took after a refresh', () => {
    const later = model({ B5: 'H' });
    expect(pruneUnavailable(['seat-B4', 'seat-B5'], later)).toEqual({
      selected: ['seat-B4'],
      lost: ['B5'],
    });
  });

  it('knows whether seats are together, counting aisles as gaps', () => {
    const m = model();
    const pick = (...labels: string[]) => labels.map((l) => seat(m, l));
    expect(adjacentGroups(pick('B5', 'B4', 'B6')).map(groupLabel)).toEqual(['B4–B6']);
    // B3 and B4 are neighbours by number but an aisle separates them.
    expect(adjacentGroups(pick('B3', 'B4')).map(groupLabel)).toEqual(['B3', 'B4']);
    expect(adjacentGroups(pick('B5', 'C5')).map(groupLabel)).toEqual(['B5', 'C5']);
  });

  it('totals prices by category', () => {
    const m = model();
    const summary = summarize(['seat-B5', 'seat-B6', 'seat-B1'], m);
    expect(summary.total).toEqual({ amountMinor: 35000 * 2 + 20000, currency: 'INR' });
    expect(summary.byCategory).toEqual([
      { name: 'Premium', count: 2, price: { amountMinor: 35000, currency: 'INR' } },
      { name: 'Regular', count: 1, price: { amountMinor: 20000, currency: 'INR' } },
    ]);
    expect(summary.together).toBe(false);
  });

  it('moves keyboard focus along rows and to the nearest seat in neighbouring rows', () => {
    const m = model();
    expect(neighbour(m, seat(m, 'B3'), 'right')?.label).toBe('B4'); // across the aisle
    expect(neighbour(m, seat(m, 'B1'), 'left')).toBeUndefined();
    expect(neighbour(m, seat(m, 'B6'), 'down')?.label).toBe('C6');
    expect(neighbour(m, seat(m, 'B6'), 'up')?.label).toMatch(/^A/);
    expect(neighbour(m, seat(m, 'A4'), 'up')).toBeUndefined();
  });
});

describe('viewport', () => {
  const full: ViewBox = { x: 0, y: 0, width: 1000, height: 500 };

  it('zooms around the focus point, keeping it fixed', () => {
    const zoomed = zoomAt(full, full, 2, { x: 250, y: 100 });
    expect(zoomed.width).toBe(500);
    expect(zoomLevel(zoomed, full)).toBe(2);
    // The focus point stays at the same relative position in the view.
    expect((250 - zoomed.x) / zoomed.width).toBeCloseTo(250 / 1000);
    expect((100 - zoomed.y) / zoomed.height).toBeCloseTo(100 / 500);
  });

  it('limits zoom in both directions', () => {
    expect(zoomAt(full, full, 100, { x: 0, y: 0 }).width).toBe(1000 / MAX_ZOOM);
    expect(zoomAt(full, full, 0.1, { x: 0, y: 0 })).toEqual(full);
  });

  it('never lets the map drift out of view', () => {
    const zoomed = zoomAt(full, full, 4, { x: 500, y: 250 });
    const far = clampView({ ...zoomed, x: 99999, y: -99999 }, full);
    expect(far.x).toBeLessThanOrEqual(full.width - far.width / 2);
    expect(far.y).toBeGreaterThanOrEqual(-far.height / 2);
  });

  it('pans just enough to reveal a focused seat', () => {
    const view: ViewBox = { x: 0, y: 0, width: 250, height: 125 };
    const moved = ensureVisible(view, full, { x: 400, y: 50 }, 20);
    expect(moved.x).toBe(400 + 20 - 250);
    expect(moved.y).toBe(0);
  });
});

describe('plan layout for multi-floor halls', () => {
  const withBalcony = makeLayout({
    hall: { widthM: 14, depthM: 16, heightM: 10 },
    screen: { widthM: 8, heightM: 3.5, bottomElevationM: 1 },
    sections: [
      {
        code: 'STALLS',
        name: 'Stalls',
        firstRowDistanceM: 4,
        rowPitchM: 1,
        seatWidthM: 0.55,
        rows: ['A', 'B', 'C', 'D'].map((label) => ({
          label,
          blocks: [{ seats: 6, category: 'REGULAR' }],
        })),
      },
      {
        code: 'BALCONY',
        name: 'Balcony',
        floorLevel: 1,
        firstRowDistanceM: 5.5,
        rowPitchM: 1,
        seatWidthM: 0.55,
        startElevationM: 4,
        riserM: 0.4,
        rows: ['P', 'Q'].map((label) => ({ label, blocks: [{ seats: 6, category: 'PREMIUM' }] })),
      },
    ],
    elements: [
      { type: 'PILLAR', box: { x: 3, y: 0, z: 4.5, w: 0.4, h: 4, d: 0.4 } },
      { type: 'BALCONY_EDGE', box: { x: 0, y: 4, z: 5, w: 6, h: 1, d: 0.2 } },
    ],
  });
  const m = buildSeatModel(withBalcony, makeSeatMap(withBalcony), PRICES);
  const at = (label: string) => m.seats.find((s) => s.label === label)!;

  it('draws the balcony as its own band below the stalls, keeping real coordinates', () => {
    expect(at('P1').z).toBe(5.5); // physically above row B…
    expect(at('P1').planZ).toBeGreaterThan(at('D1').planZ + 2); // …but drawn after row D
    expect(at('A1').planZ).toBe(at('A1').z);
    expect(m.floorBands).toEqual([{ floorLevel: 1, label: 'Balcony', planZ: expect.any(Number) }]);
    expect(m.floorBands[0]!.planZ).toBeGreaterThan(at('D1').planZ);
    expect(m.floorBands[0]!.planZ).toBeLessThan(at('P1').planZ);
  });

  it('places each element on its own floor', () => {
    const [pillar, edge] = m.elements;
    expect(pillar).toMatchObject({ type: 'PILLAR', planZ: 4.5 });
    expect(edge!.planZ).toBeGreaterThan(at('D1').planZ); // drawn with the balcony band
    expect(m.bounds.maxZ).toBeGreaterThan(at('Q1').planZ);
  });
});

describe('stage colours', () => {
  it('keeps category colours that read on the stage and replaces dark ones', () => {
    expect(stageOutline('#B9B0C4')).toBe('#B9B0C4');
    expect(stageOutline('#2a2a2a')).toBe('var(--color-success-bright)');
    expect(contrastRatio('#eeede8', '#0d0d0d')).toBeGreaterThan(15);
  });

  it('shortens whole prices for headings', () => {
    expect(formatShortPrice({ amountMinor: 35000, currency: 'INR' })).toBe('₹350');
    expect(formatShortPrice({ amountMinor: 35050, currency: 'INR' })).toBe('₹350.50');
  });
});

describe('seat colours shared with the 3D view', () => {
  it('gives each seat its category tone, the same rule the 3D scene uses', () => {
    const m = model();
    const tones = categoryTones(m.seats);
    expect(sceneTones).toBe(categoryTones);
    expect(SCENE_TONE_HEX).toBe(TONE_HEX);
    for (const seat of m.seats) expect(seat.colorHex).toBe(TONE_HEX[tones.get(seat.categoryId)!]);
    // The cheaper category is the neutral tone, the dearer one premium.
    expect(new Set(m.seats.map((s) => s.colorHex))).toEqual(
      new Set([TONE_HEX.regular, TONE_HEX.premium]),
    );
  });
});
