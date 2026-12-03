import { layoutSpecSchema } from '@theatre-buddy/contracts';
import {
  computeViewMetrics,
  generateLayout,
  validateLayout,
  viewScore,
} from '@theatre-buddy/venue-geometry';
import { describe, expect, it } from 'vitest';
import { DEMO_VENUES } from './demo-data.js';
import { DEMO_LAYOUTS, demoLayoutKey } from './demo-layouts.js';

describe('demo layouts', () => {
  const halls = DEMO_VENUES.flatMap((venue) =>
    venue.halls.map((hall) => ({
      key: demoLayoutKey(venue.slug, hall.name),
      categories: venue.categories.map((c) => c.code),
    })),
  );

  it('defines a layout for every demo hall', () => {
    expect(Object.keys(DEMO_LAYOUTS).sort()).toEqual(halls.map((h) => h.key).sort());
  });

  it.each(halls)(
    '$key is valid geometry using only its theatre categories',
    ({ key, categories }) => {
      const { spec: input, houseSeats } = DEMO_LAYOUTS[key]!;
      const spec = layoutSpecSchema.parse(input);
      const layout = generateLayout(spec);
      expect(validateLayout(layout, spec)).toEqual([]);
      for (const seat of layout.seats) expect(categories).toContain(seat.category);
      const labels = new Set(layout.seats.map((s) => s.label));
      for (const house of houseSeats) expect(labels.has(house)).toBe(true);
    },
  );

  it('gives the pillar hall a measurably obstructed seat behind the pillar', () => {
    const layout = generateLayout(
      layoutSpecSchema.parse(DEMO_LAYOUTS['orbit-screens-pune/Screen 2']!.spec),
    );
    const metrics = computeViewMetrics(layout);
    const worst = Math.max(...metrics.map((m) => m.obstruction));
    expect(worst).toBeGreaterThan(0.05);
    const scores = metrics.map(viewScore);
    expect(Math.min(...scores)).toBeLessThan(Math.max(...scores) - 20);
  });
});
