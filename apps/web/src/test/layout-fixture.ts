import {
  layoutSpecSchema,
  type Layout,
  type LayoutSpecInput,
  type SeatMap,
  type SeatStateCode,
  type ShowDetail,
} from '@theatre-buddy/contracts';
import { computeViewMetrics, generateLayout, viewScore } from '@theatre-buddy/venue-geometry';

export const CATEGORIES = [
  { id: 'cat-regular', code: 'REGULAR', name: 'Regular', colorHex: '#B9B0C4' },
  { id: 'cat-premium', code: 'PREMIUM', name: 'Premium', colorHex: '#B4485F' },
];

/** Three rows: A (wheelchair spaces at the ends), B and C of 3 + 6 + 3 seats. */
export const SMALL_HALL: LayoutSpecInput = {
  hall: { widthM: 12, depthM: 10, heightM: 7 },
  screen: { widthM: 8, heightM: 3.5, bottomElevationM: 1 },
  sections: [
    {
      code: 'MAIN',
      name: 'Main',
      firstRowDistanceM: 4,
      rowPitchM: 1,
      seatWidthM: 0.55,
      riserM: 0.3,
      rows: [
        {
          label: 'A',
          blocks: [
            { seats: 1, category: 'REGULAR', seatType: 'WHEELCHAIR_SPACE' },
            { seats: 6, category: 'REGULAR' },
            { seats: 1, category: 'REGULAR', seatType: 'WHEELCHAIR_SPACE' },
          ],
        },
        ...['B', 'C'].map((label) => ({
          label,
          blocks: [
            { seats: 3, category: 'REGULAR' },
            { seats: 6, category: 'PREMIUM' },
            { seats: 3, category: 'REGULAR' },
          ],
        })),
      ],
    },
  ],
};

/** Builds a Layout DTO with real coordinates from the geometry package. Seat ids are `seat-<label>`. */
export function makeLayout(input: LayoutSpecInput = SMALL_HALL): Layout {
  const generated = generateLayout(layoutSpecSchema.parse(input));
  const metrics = computeViewMetrics(generated);
  const categoryId = (code: string) => CATEGORIES.find((c) => c.code === code)!.id;
  return {
    id: 'layout-1',
    hallId: 'hall-1',
    version: 1,
    geometryHash: 'x'.repeat(64),
    hall: generated.hall,
    screen: { ...generated.screen, curvatureRadiusM: generated.screen.curvatureRadiusM ?? null },
    sections: generated.sections.map((s) => ({
      id: `section-${s.code}`,
      code: s.code,
      name: s.name,
      floorLevel: s.floorLevel,
    })),
    rows: generated.rows.map((r) => ({
      id: `row-${r.label}`,
      sectionId: `section-${r.sectionCode}`,
      label: r.label,
      sortOrder: r.sortOrder,
      floorElevationM: r.floorElevationM,
      zM: r.zM,
    })),
    seats: generated.seats.map((s, i) => ({
      id: `seat-${s.label}`,
      rowId: `row-${s.rowLabel}`,
      sectionId: `section-${s.sectionCode}`,
      categoryId: categoryId(s.category),
      label: s.label,
      number: s.number,
      indexInRow: s.indexInRow,
      segment: s.segment,
      type: s.seatType,
      position: s.position,
      rotationYDeg: s.rotationYDeg,
      widthM: s.widthM,
      depthM: s.depthM,
      eyeHeightM: s.eyeHeightM,
      sellable: s.sellable,
      viewScore: viewScore(metrics[i]!),
      viewMetrics: metrics[i]!,
    })),
    elements: generated.elements.map((e) => ({
      type: e.type,
      box: e.box,
      blocksView: e.blocksView,
    })),
    categories: CATEGORIES,
  };
}

/** Every seat available except the given overrides. */
export function makeSeatMap(
  layout: Layout,
  overrides: Record<string, SeatStateCode> = {},
): SeatMap {
  return {
    showId: 'show-1',
    layoutId: layout.id,
    version: 1,
    serverTime: '2026-12-20T10:00:00Z',
    seats: layout.seats.filter((s) => s.sellable).map((s) => [s.id, overrides[s.label] ?? 'A']),
  };
}

export const PRICES: ShowDetail['prices'] = [
  { ...CATEGORIES[0]!, price: { amountMinor: 20000, currency: 'INR' } },
  { ...CATEGORIES[1]!, price: { amountMinor: 35000, currency: 'INR' } },
];
