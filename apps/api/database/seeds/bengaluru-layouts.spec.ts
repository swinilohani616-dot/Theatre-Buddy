import { layoutSpecSchema } from '@theatre-buddy/contracts';
import {
  computeViewMetrics,
  generateLayout,
  validateLayout,
  type GeneratedLayout,
} from '@theatre-buddy/venue-geometry';
import { describe, expect, it } from 'vitest';
import { loadSnapshot } from '../catalog/snapshot.js';
import { BENGALURU_LAYOUTS, hallLayoutKey } from './bengaluru-layouts.js';
import { BENGALURU_VENUES } from './bengaluru-venues.js';

const snapshot = loadSnapshot();
const halls = BENGALURU_VENUES.flatMap((venue) =>
  venue.halls.map((hall) => ({
    key: hallLayoutKey(venue.cinemaId, hall.name),
    venue,
    hall,
  })),
);
const layoutOf = (key: string): GeneratedLayout =>
  generateLayout(layoutSpecSchema.parse(BENGALURU_LAYOUTS[key]!.spec));
const seatsIn = (key: string) => layoutOf(key).seats.length;

describe('Bengaluru layouts', () => {
  it('defines exactly one layout per catalog screen, at most four screens per cinema', () => {
    expect(Object.keys(BENGALURU_LAYOUTS).sort()).toEqual(halls.map((h) => h.key).sort());
    for (const venue of BENGALURU_VENUES) expect(venue.halls.length).toBeLessThanOrEqual(4);
  });

  it('only uses cinemas that are in the snapshot', () => {
    const ids = snapshot.cinemas.map((c) => c.id);
    for (const venue of BENGALURU_VENUES) expect(ids).toContain(venue.cinemaId);
  });

  it.each(halls)('$key is valid and every seat class it uses is priced', ({ key, venue, hall }) => {
    const { spec: input, houseSeats } = BENGALURU_LAYOUTS[key]!;
    const spec = layoutSpecSchema.parse(input);
    const layout = generateLayout(spec);
    expect(validateLayout(layout, spec)).toEqual([]);
    const used = new Set(layout.seats.map((s) => s.category));
    // Priced classes are exactly the classes the layout uses, and the venue defines them.
    expect([...used].sort()).toEqual(Object.keys(hall.prices).sort());
    const venueCodes = venue.classes.map((c) => c.code);
    for (const code of used) expect(venueCodes).toContain(code);
    const labels = new Set(layout.seats.map((s) => s.label));
    expect(houseSeats.length).toBeGreaterThan(0);
    for (const house of houseSeats) expect(labels.has(house)).toBe(true);
  });

  it('matches the sourced seat counts', () => {
    expect(seatsIn('pvr-nexus-koramangala/Audi 1')).toBe(347); // ad-sales listing
    expect(seatsIn('pvr-superplex-forum-kanakapura/ICE')).toBe(237); // BusinessWorld
    // Director's Cut: 243 over five audis; the two modelled audis are 51 + 48.
    expect(seatsIn('pvr-directors-cut-rex-walk/Audi 1')).toBe(51);
    expect(seatsIn('pvr-directors-cut-rex-walk/Audi 2')).toBe(48);
  });

  it.each(halls)(
    '$key letters rows from the screen and puts dearer classes behind',
    ({ key, hall }) => {
      const layout = layoutOf(key);
      const stalls = layout.rows.filter(
        (r) => layout.sections.find((s) => s.code === r.sectionCode)!.floorLevel === 0,
      );
      expect(stalls[0]!.label).toBe('A');
      const byDistance = [...stalls].sort((a, b) => a.zM - b.zM).map((r) => r.label);
      expect(byDistance).toEqual(stalls.map((r) => r.label));
      // Weekday price never falls going backwards through the ground floor.
      const priceOfRow = (label: string) => {
        const seat = layout.seats.find((s) => s.rowLabel === label)!;
        return hall.prices[seat.category]!.weekday;
      };
      const prices = byDistance.map(priceOfRow);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
    },
  );

  it('gives stadium audis of cinemas that advertise wheelchair access wheelchair spaces', () => {
    for (const { key, venue } of halls) {
      const cinema = snapshot.cinemas.find((c) => c.id === venue.cinemaId)!;
      if (!cinema.amenities.includes('WHEELCHAIR_ACCESS') || key.endsWith('/4DX')) continue;
      const layout = layoutOf(key);
      // All-recliner luxury audis are stepped platforms; only stadium audis are checked.
      if (!layout.seats.some((s) => s.seatType === 'STANDARD')) continue;
      const spaces = layout.seats.filter((s) => s.seatType === 'WHEELCHAIR_SPACE');
      expect(spaces.length, key).toBeGreaterThan(0);
    }
  });

  it('builds IMAX halls with a large curved screen and curved rows', () => {
    for (const key of ['pvr-nexus-koramangala/IMAX', 'inox-mantri-square/IMAX']) {
      const layout = layoutOf(key);
      expect(layout.screen.type).toBe('IMAX');
      expect(layout.screen.widthM).toBeGreaterThanOrEqual(20);
      expect(layout.seats.length).toBeGreaterThanOrEqual(250);
      expect(layout.seats.length).toBeLessThanOrEqual(350);
      // Seats away from the centre line turn towards the screen.
      expect(layout.seats.some((s) => Math.abs(s.rotationYDeg) > 5)).toBe(true);
      // The front row is far more immersive than the back row.
      const metrics = computeViewMetrics(layout);
      const angle = (row: string) =>
        Math.max(
          ...layout.seats
            .map((s, i) => [s, metrics[i]!] as const)
            .filter(([s]) => s.rowLabel === row)
            .map(([, m]) => m.horizontalViewingAngleDeg),
        );
      expect(angle('A')).toBeGreaterThan(angle('P') + 20);
    }
  });

  it('builds small 4DX halls of four-seat motion benches without wheelchair spaces', () => {
    for (const key of ['pvr-nexus-koramangala/4DX', 'pvr-superplex-forum-kanakapura/4DX']) {
      const spec = layoutSpecSchema.parse(BENGALURU_LAYOUTS[key]!.spec);
      for (const row of spec.sections.flatMap((s) => s.rows)) {
        expect(row.blocks.every((b) => b.seats === 4)).toBe(true);
      }
      const layout = generateLayout(spec);
      expect(layout.seats.length).toBeLessThanOrEqual(150);
      expect(layout.seats.some((s) => s.seatType === 'WHEELCHAIR_SPACE')).toBe(false);
    }
  });

  it('gives single screens a raised balcony with doubled row letters over the stalls', () => {
    for (const key of ['santosh-gandhinagar/Screen 1', 'kamakhya-banashankari/Screen 1']) {
      const layout = layoutOf(key);
      const balcony = layout.sections.find((s) => s.floorLevel === 1)!;
      expect(balcony.code).toBe('BALCONY');
      const balconyRows = layout.rows.filter((r) => r.sectionCode === 'BALCONY');
      expect(balconyRows.map((r) => r.label)[0]).toBe('AA');
      const stallsTop = Math.max(
        ...layout.rows.filter((r) => r.sectionCode !== 'BALCONY').map((r) => r.floorElevationM),
      );
      expect(Math.min(...balconyRows.map((r) => r.floorElevationM))).toBeGreaterThan(stallsTop + 3);
      expect(layout.elements.some((e) => e.type === 'BALCONY_EDGE')).toBe(true);
      expect(layout.seats.length).toBeGreaterThanOrEqual(700);
    }
    expect(seatsIn('santosh-gandhinagar/Screen 1')).toBe(1000);
    expect(seatsIn('kamakhya-banashankari/Screen 1')).toBe(800);
  });

  it("gives Director's Cut its sourced 750 mm recliners with 1.2 m legroom", () => {
    const spec = layoutSpecSchema.parse(
      BENGALURU_LAYOUTS['pvr-directors-cut-rex-walk/Audi 1']!.spec,
    );
    const section = spec.sections[0]!;
    expect(section.seatWidthM).toBeGreaterThanOrEqual(0.75);
    // Legroom = pitch minus the 0.9 m recliner footprint.
    expect(section.rowPitchM - 0.9).toBeGreaterThanOrEqual(1.2);
  });
});
