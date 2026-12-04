import { describe, expect, it } from 'vitest';
import { makeLayout, makeSeatMap, PRICES } from '../../../test/layout-fixture';
import { buildSeatModel, type MapSeatState } from '../../seat-map/model';
import { audienceCaption, audienceSeats } from './audience-seats';
import {
  AISLE_STAIR_WIDTH_M,
  aisleSteps,
  buildDressing,
  HALF_STEP_MIN_RISE_M,
  MIN_AISLE_M,
  rowAisles,
  stallsFloorAt,
} from './hall-dressing';
import { categoryTones } from './palette';
import { posterLayout, screenPicture, usablePosterUrl, wrapTitle } from './poster-screen';
import { buildRiserSteps } from './riser-steps';
import { buildSceneData } from './scene-data';

const layout = makeLayout();
const money = (amountMinor: number) => ({ amountMinor, currency: 'INR' as const });

describe('category tones', () => {
  it('makes recliners lagoon, the cheapest category regular and dearer ones premium', () => {
    const tones = categoryTones([
      { categoryId: 'classic', type: 'STANDARD', price: money(20000) },
      { categoryId: 'prime', type: 'STANDARD', price: money(35000) },
      { categoryId: 'wheel', type: 'WHEELCHAIR_SPACE', price: money(20000) },
      { categoryId: 'lounge', type: 'RECLINER', price: money(70000) },
      { categoryId: 'unpriced', type: 'STANDARD', price: null },
    ]);
    expect(Object.fromEntries(tones)).toEqual({
      classic: 'regular',
      prime: 'premium',
      wheel: 'regular',
      lounge: 'recliner',
      unpriced: 'regular',
    });
  });

  it('keeps a hall with one ordinary category neutral', () => {
    const tones = categoryTones([
      { categoryId: 'prime', type: 'STANDARD', price: money(41000) },
      { categoryId: 'recliner', type: 'RECLINER', price: money(80000) },
    ]);
    expect(tones.get('prime')).toBe('regular');
    expect(tones.get('recliner')).toBe('recliner');
  });

  it('works on the seat map model the viewer receives', () => {
    const model = buildSeatModel(layout, makeSeatMap(layout), PRICES);
    const tones = categoryTones(model.seats);
    expect(new Set(tones.values())).toEqual(new Set(['regular', 'premium']));
  });
});

describe('audience silhouettes', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const states: Record<string, MapSeatState> = { a: 'B', b: 'H', c: 'A', d: 'M', e: 'B', f: 'X' };
  const stateOf = (id: string) => states[id];

  it('seats people where others have booked or are holding, never in your seats', () => {
    const audience = audienceSeats({
      seatIds: ids,
      stateOf,
      selected: new Set(['c']),
      viewSeatId: 'e',
    });
    expect(audience).toEqual({ seatIds: ['a', 'b'], fullHouse: false });
    expect(audienceCaption(audience)).toBe('Audience: 2 seats taken by other people');
  });

  it('fills every other seat as a worst-case preview when nobody has booked', () => {
    const audience = audienceSeats({
      seatIds: ids,
      stateOf: (id) => (id === 'd' ? 'M' : 'A'),
      selected: new Set(['c']),
      viewSeatId: 'a',
    });
    expect(audience).toEqual({ seatIds: ['b', 'e', 'f'], fullHouse: true });
    expect(audienceCaption(audience)).toMatch(/nobody has booked yet/);
  });

  it('places one person per drawable seat, at the seat, facing its way', () => {
    const scene = buildSceneData(layout);
    if (!scene.ok) throw new Error(scene.reason);
    expect(scene.data.people).toHaveLength(layout.seats.length);
    for (const seat of layout.seats) {
      const person = scene.data.people.find((p) => p.seatId === seat.id)!;
      expect(person.floor).toEqual(seat.position);
      expect(person.rotationY).toBeCloseTo((seat.rotationYDeg * Math.PI) / 180, 12);
      expect(person.eyeHeight).toBe(seat.eyeHeightM);
    }
  });
});

describe('hall dressing', () => {
  const steps = buildRiserSteps(layout);
  const dressing = buildDressing(layout, steps);

  it('finds the aisles between seat blocks and beside the walls', () => {
    const rowB = layout.rows.find((r) => r.label === 'B')!;
    const seats = layout.seats.filter((s) => s.rowId === rowB.id);
    const aisles = rowAisles(seats, layout.hall.widthM);
    expect(aisles.length).toBeGreaterThanOrEqual(2);
    for (const x of aisles) {
      // No seat footprint covers an aisle centre.
      for (const seat of seats) {
        expect(Math.abs(seat.position.x - x)).toBeGreaterThanOrEqual(
          seat.widthM / 2 + MIN_AISLE_M / 2 - 1e-9,
        );
      }
    }
    expect(rowAisles([], 10)).toEqual([]);
  });

  it('puts a step light in every aisle of every raised row, on the riser face', () => {
    expect(dressing.stepLights.length).toBeGreaterThan(0);
    for (const light of dressing.stepLights) {
      expect(Math.abs(light.position.x)).toBeLessThan(layout.hall.widthM / 2);
      expect(light.position.y).toBeGreaterThanOrEqual(0);
      expect(light.floorY ?? 0).toBeLessThanOrEqual(light.position.y);
    }
  });

  it('lines the side walls with panels facing into the room, above the floor', () => {
    const floorAt = stallsFloorAt(layout);
    const sides = dressing.panels.filter((p) => Math.abs(p.rotationY) === Math.PI / 2);
    expect(sides.length).toBeGreaterThan(4);
    for (const panel of sides) {
      // A panel on the left wall (x < 0) faces +x: rotationY = +90°.
      expect(Math.sign(panel.rotationY)).toBe(-Math.sign(panel.centre.x));
      expect(panel.centre.y - panel.height / 2).toBeGreaterThan(floorAt(panel.centre.z));
      expect(panel.centre.y + panel.height / 2).toBeLessThan(layout.hall.heightM);
    }
    expect(new Set(sides.map((p) => p.tone))).toEqual(new Set([0, 1]));
    expect(dressing.exits).toHaveLength(4);
  });

  it('sets vertical LED strips in the reveals between side-wall panels', () => {
    expect(dressing.strips.length).toBeGreaterThan(0);
    const sides = dressing.panels.filter((p) => Math.abs(p.rotationY) === Math.PI / 2);
    for (const strip of dressing.strips) {
      // On a side wall, facing into the room, between two panels, within their height.
      expect(Math.abs(strip.centre.x)).toBeCloseTo(layout.hall.widthM / 2, 0);
      expect(Math.sign(strip.rotationY)).toBe(-Math.sign(strip.centre.x));
      const onWall = sides.filter((p) => Math.sign(p.centre.x) === Math.sign(strip.centre.x));
      const behind = onWall.filter((p) => p.centre.z < strip.centre.z);
      const ahead = onWall.filter((p) => p.centre.z > strip.centre.z);
      expect(behind.length).toBeGreaterThan(0);
      expect(ahead.length).toBeGreaterThan(0);
      expect(strip.height).toBeGreaterThan(0.5);
    }
  });

  it('hangs downlights on the ceiling over the aisles', () => {
    expect(dressing.downlights.length).toBeGreaterThan(0);
    const aisles = new Set(dressing.stepLights.map((l) => Math.round(l.position.x * 10) / 10));
    for (const light of dressing.downlights) {
      expect(light.y).toBe(layout.hall.heightM);
      expect(light.z).toBeGreaterThan(0);
      expect(light.z).toBeLessThan(layout.hall.depthM);
      expect(aisles.has(light.x)).toBe(true);
    }
  });

  it('adds a half step in an aisle where a rise is too tall, standing on the tread below', () => {
    // The fixture's 0.3 m rise is above the threshold: every raised aisle gets a half step.
    expect(dressing.aisleSteps.length).toBe(
      dressing.stepLights.filter(
        (l) => l.position.y + 0.07 - (l.floorY ?? 0) > HALF_STEP_MIN_RISE_M,
      ).length,
    );
    for (const step of dressing.aisleSteps) {
      const light = dressing.stepLights.find(
        (l) =>
          l.position.x === step.centre.x &&
          Math.abs(l.position.z - 0.006 - (step.centre.z + step.size.z / 2)) < 1e-9,
      )!;
      expect(light).toBeTruthy();
      const rise = light.position.y + 0.07 - light.floorY!;
      // Half the rise, on the lower tread, in front of the riser.
      expect(step.size.y).toBeCloseTo(rise / 2, 9);
      expect(step.centre.y - step.size.y / 2).toBeCloseTo(light.floorY!, 9);
      expect(step.size.x).toBe(AISLE_STAIR_WIDTH_M);
    }
    expect(aisleSteps([{ position: { x: 0, y: 0.1, z: 5 }, rotationY: 0, floorY: 0 }])).toEqual([]);
  });

  it('reads the stalls floor height from the rake', () => {
    const floorAt = stallsFloorAt(layout);
    const rows = [...layout.rows].sort((a, b) => a.zM - b.zM);
    expect(floorAt(0)).toBe(0);
    expect(floorAt(rows[rows.length - 1]!.zM)).toBe(rows[rows.length - 1]!.floorElevationM);
  });
});

describe('poster on the screen', () => {
  it('shows the poster only once it has loaded, and the glow otherwise', () => {
    const url = 'https://image.tmdb.org/t/p/w500/poster.jpg';
    expect(screenPicture(url, 'loaded')).toBe('poster');
    expect(screenPicture(url, 'loading')).toBe('glow');
    expect(screenPicture(url, 'failed')).toBe('glow'); // network error or no CORS
    expect(screenPicture(null, 'loaded')).toBe('glow');
    expect(screenPicture(undefined, 'idle')).toBe('glow');
    expect(usablePosterUrl('javascript:alert(1)')).toBeNull();
    expect(usablePosterUrl('data:image/png;base64,AAAA')).toBeNull();
    expect(usablePosterUrl('')).toBeNull();
    expect(usablePosterUrl(url)).toBe(url);
  });

  it('letterboxes the poster on a wide screen with the title beside it', () => {
    const layout = posterLayout(2048, 1120, 500, 750);
    // The backdrop covers the whole picture.
    expect(layout.backdrop.width).toBeGreaterThanOrEqual(2048);
    expect(layout.backdrop.height).toBeGreaterThanOrEqual(1120);
    // The poster keeps its 2:3 shape, fits inside, and leaves room on the right.
    expect(layout.poster.width / layout.poster.height).toBeCloseTo(500 / 750, 6);
    expect(layout.poster.y).toBeGreaterThan(0);
    expect(layout.poster.y + layout.poster.height).toBeLessThan(1120);
    expect(layout.title).not.toBeNull();
    expect(layout.title!.x).toBeGreaterThan(layout.poster.x + layout.poster.width);
    expect(layout.title!.x + layout.title!.maxWidth).toBeLessThanOrEqual(2048);
  });

  it('centres the poster without a title on a squarer picture', () => {
    const layout = posterLayout(1000, 900, 500, 750);
    expect(layout.title).toBeNull();
    expect(layout.poster.x + layout.poster.width / 2).toBeCloseTo(500, 6);
  });

  it('wraps a long title into at most three lines', () => {
    const measure = (text: string) => text.length * 10;
    expect(wrapTitle('The Hunger Games: Sunrise on the Reaping', 200, measure)).toEqual([
      'The Hunger Games:',
      'Sunrise on the',
      'Reaping',
    ]);
    expect(wrapTitle('a b c d e f g h', 10, measure)).toEqual(['a', 'b', 'c…']);
  });
});
