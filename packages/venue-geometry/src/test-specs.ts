import { layoutSpecSchema, type LayoutSpec, type LayoutSpecInput } from '@theatre-buddy/contracts';

/** Parses a spec through the real contract schema, so tests use the same defaults as the API. */
export function spec(input: LayoutSpecInput): LayoutSpec {
  return layoutSpecSchema.parse(input);
}

const row = (
  label: string,
  blocks: [number, string][] = [
    [4, 'REGULAR'],
    [10, 'PREMIUM'],
    [4, 'REGULAR'],
  ],
) => ({
  label,
  blocks: blocks.map(([seats, category]) => ({ seats, category })),
});

/** A plain 6-row hall with two aisles and a 0.35 m rake per row. */
export const SIMPLE: LayoutSpecInput = {
  hall: { widthM: 16, depthM: 18, heightM: 8 },
  screen: { widthM: 10, heightM: 4.2, bottomElevationM: 1.0 },
  sections: [
    {
      code: 'MAIN',
      name: 'Main',
      firstRowDistanceM: 4,
      rowPitchM: 1,
      seatWidthM: 0.55,
      aisleWidthM: 1.2,
      riserM: 0.35,
      rows: ['A', 'B', 'C', 'D', 'E', 'F'].map((label) => row(label)),
    },
  ],
};

/** Same hall with a flat floor: rows in front block more of the picture. */
export const FLAT_FLOOR: LayoutSpecInput = {
  ...SIMPLE,
  sections: [{ ...SIMPLE.sections[0]!, riserM: 0 }],
};
