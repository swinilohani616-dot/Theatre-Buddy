/**
 * DEMO DATA: seat layouts for the demo halls (fictional, but with realistic dimensions:
 * ~0.55 m seats, ~1.0 m row pitch, 1.2 m aisles, recliners at 0.9 m × 1.7 m pitch).
 */
import type { LayoutSpecInput } from '@theatre-buddy/contracts';

interface DemoLayout {
  spec: LayoutSpecInput;
  /** Seats held back by the theatre for every show (shown as unavailable). */
  houseSeats: string[];
}

const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: easily confused with 1 and 0

/** Rows labelled from `from` (index into `letters`) with the same blocks. */
function rows(
  from: number,
  count: number,
  blocks: [number, string, ('RECLINER' | 'WHEELCHAIR_SPACE')?][],
) {
  return Array.from({ length: count }, (_, i) => ({
    label: letters[from + i]!,
    blocks: blocks.map(([seats, category, seatType]) => ({
      seats,
      category,
      ...(seatType && { seatType }),
    })),
  }));
}

export const DEMO_LAYOUTS: Record<string, DemoLayout> = {
  // A large IMAX hall: curved screen and gently curved, steeply raked rows.
  'galaxy-central-pune/Audi 1 IMAX': {
    spec: {
      hall: { widthM: 26, depthM: 30, heightM: 15 },
      screen: {
        type: 'IMAX',
        widthM: 22,
        heightM: 12,
        bottomElevationM: 1.2,
        curvatureRadiusM: 40,
      },
      sections: [
        {
          code: 'FRONT',
          name: 'Front',
          firstRowDistanceM: 6,
          rowPitchM: 1.0,
          seatWidthM: 0.55,
          riserM: 0.25,
          curveRadiusM: 36,
          rows: [
            {
              label: 'A',
              blocks: [
                { seats: 2, category: 'REGULAR', seatType: 'WHEELCHAIR_SPACE' },
                { seats: 14, category: 'REGULAR' },
                { seats: 2, category: 'REGULAR', seatType: 'WHEELCHAIR_SPACE' },
              ],
            },
            ...rows(1, 4, [
              [6, 'REGULAR'],
              [14, 'REGULAR'],
              [6, 'REGULAR'],
            ]),
          ],
        },
        {
          code: 'MIDDLE',
          name: 'Premium',
          firstRowDistanceM: 11.5,
          rowPitchM: 1.05,
          seatWidthM: 0.55,
          startElevationM: 1.5,
          riserM: 0.4,
          curveRadiusM: 41.5,
          rows: rows(5, 7, [
            [6, 'PREMIUM'],
            [14, 'PREMIUM'],
            [6, 'PREMIUM'],
          ]),
        },
        {
          code: 'LOUNGE',
          name: 'Recliner lounge',
          firstRowDistanceM: 19.5,
          rowPitchM: 1.8,
          seatWidthM: 0.9,
          startElevationM: 4.6,
          riserM: 0.5,
          curveRadiusM: 49.5,
          rows: rows(12, 2, [
            [4, 'RECLINER', 'RECLINER'],
            [8, 'RECLINER', 'RECLINER'],
            [4, 'RECLINER', 'RECLINER'],
          ]),
        },
      ],
    },
    houseSeats: ['N1', 'N2'],
  },
  // A standard multiplex screen.
  'galaxy-central-pune/Audi 2': {
    spec: {
      hall: { widthM: 16, depthM: 19, heightM: 8 },
      screen: { widthM: 12, heightM: 5, bottomElevationM: 1.1 },
      sections: [
        {
          code: 'REGULAR',
          name: 'Regular',
          firstRowDistanceM: 4.5,
          rowPitchM: 1.0,
          seatWidthM: 0.55,
          riserM: 0.3,
          rows: rows(0, 5, [
            [4, 'REGULAR'],
            [10, 'REGULAR'],
            [4, 'REGULAR'],
          ]),
        },
        {
          code: 'PREMIUM',
          name: 'Premium',
          firstRowDistanceM: 9.5,
          rowPitchM: 1.05,
          seatWidthM: 0.55,
          startElevationM: 1.5,
          riserM: 0.35,
          rows: rows(5, 5, [
            [4, 'PREMIUM'],
            [10, 'PREMIUM'],
            [4, 'PREMIUM'],
          ]),
        },
        {
          code: 'RECLINER',
          name: 'Recliners',
          firstRowDistanceM: 15.5,
          rowPitchM: 1.8,
          seatWidthM: 0.9,
          startElevationM: 3.6,
          riserM: 0.4,
          rows: rows(10, 1, [
            [3, 'RECLINER', 'RECLINER'],
            [6, 'RECLINER', 'RECLINER'],
            [3, 'RECLINER', 'RECLINER'],
          ]),
        },
      ],
    },
    houseSeats: ['K1'],
  },
  // Neighbourhood screen with an older, flatter floor.
  'orbit-screens-pune/Screen 1': {
    spec: {
      hall: { widthM: 13, depthM: 14, heightM: 7 },
      screen: { widthM: 9, heightM: 3.8, bottomElevationM: 1.2 },
      sections: [
        {
          code: 'MAIN',
          name: 'Stalls',
          firstRowDistanceM: 4,
          rowPitchM: 0.95,
          seatWidthM: 0.52,
          riserM: 0.15,
          rows: rows(0, 6, [
            [4, 'REGULAR'],
            [8, 'REGULAR'],
            [4, 'REGULAR'],
          ]),
        },
        {
          code: 'BACK',
          name: 'Premium',
          firstRowDistanceM: 9.8,
          rowPitchM: 1.0,
          seatWidthM: 0.55,
          startElevationM: 1.0,
          riserM: 0.3,
          rows: rows(6, 3, [
            [4, 'PREMIUM'],
            [8, 'PREMIUM'],
            [4, 'PREMIUM'],
          ]),
        },
      ],
    },
    houseSeats: ['J16'],
  },
  // Same shape plus a structural pillar standing in the left aisle.
  'orbit-screens-pune/Screen 2': {
    spec: {
      hall: { widthM: 13, depthM: 14, heightM: 7 },
      screen: { widthM: 9, heightM: 3.8, bottomElevationM: 1.2 },
      sections: [
        {
          code: 'MAIN',
          name: 'Stalls',
          firstRowDistanceM: 4,
          rowPitchM: 1.0,
          seatWidthM: 0.55,
          riserM: 0.25,
          rows: rows(0, 6, [
            [4, 'REGULAR'],
            [8, 'REGULAR'],
            [4, 'REGULAR'],
          ]),
        },
        {
          code: 'BACK',
          name: 'Premium',
          firstRowDistanceM: 10,
          rowPitchM: 1.0,
          seatWidthM: 0.55,
          startElevationM: 1.5,
          riserM: 0.3,
          rows: rows(6, 3, [
            [4, 'PREMIUM'],
            [8, 'PREMIUM'],
            [4, 'PREMIUM'],
          ]),
        },
      ],
      // Left aisle centre: −(16 × 0.55 + 2 × 1.2)/2 + 4 × 0.55 + 0.6 = −2.8 m; between rows B and C.
      elements: [{ type: 'PILLAR', box: { x: -2.8, y: 0, z: 5.5, w: 0.45, h: 7, d: 0.4 } }],
    },
    houseSeats: [],
  },
  // Curved stadium seating.
  'lakeside-cinemas-bengaluru/Atmos Hall': {
    spec: {
      hall: { widthM: 18, depthM: 20, heightM: 9 },
      screen: {
        type: 'CURVED',
        widthM: 14,
        heightM: 6,
        bottomElevationM: 1.0,
        curvatureRadiusM: 30,
      },
      sections: [
        {
          code: 'REGULAR',
          name: 'Regular',
          firstRowDistanceM: 5,
          rowPitchM: 1.0,
          seatWidthM: 0.55,
          riserM: 0.35,
          curveRadiusM: 25,
          rows: rows(0, 6, [
            [5, 'REGULAR'],
            [12, 'REGULAR'],
            [5, 'REGULAR'],
          ]),
        },
        {
          code: 'PREMIUM',
          name: 'Premium',
          firstRowDistanceM: 11,
          rowPitchM: 1.05,
          seatWidthM: 0.55,
          startElevationM: 2.1,
          riserM: 0.4,
          curveRadiusM: 31,
          rows: rows(6, 5, [
            [5, 'PREMIUM'],
            [12, 'PREMIUM'],
            [5, 'PREMIUM'],
          ]),
        },
      ],
    },
    houseSeats: ['L1', 'L22'],
  },
  // A small, all-recliner hall.
  'lakeside-cinemas-bengaluru/Recliner Hall': {
    spec: {
      hall: { widthM: 14, depthM: 16, heightM: 7 },
      screen: { widthM: 9, heightM: 3.8, bottomElevationM: 1.0 },
      sections: [
        {
          code: 'FRONT',
          name: 'Premium',
          firstRowDistanceM: 4.5,
          rowPitchM: 1.05,
          seatWidthM: 0.6,
          riserM: 0.3,
          rows: rows(0, 2, [
            [4, 'PREMIUM'],
            [8, 'PREMIUM'],
            [4, 'PREMIUM'],
          ]),
        },
        {
          code: 'RECLINERS',
          name: 'Recliners',
          firstRowDistanceM: 7.2,
          rowPitchM: 1.75,
          seatWidthM: 0.9,
          startElevationM: 0.8,
          riserM: 0.45,
          rows: rows(2, 4, [
            [2, 'RECLINER', 'RECLINER'],
            [6, 'RECLINER', 'RECLINER'],
            [2, 'RECLINER', 'RECLINER'],
          ]),
        },
      ],
    },
    houseSeats: [],
  },
  // A heritage single screen with a balcony over the back of the stalls.
  'the-lantern-theatre-bengaluru/Main Hall': {
    spec: {
      hall: { widthM: 20, depthM: 24, heightM: 13 },
      screen: { widthM: 13, heightM: 5.5, bottomElevationM: 1.5 },
      sections: [
        {
          code: 'STALLS',
          name: 'Stalls',
          firstRowDistanceM: 5,
          rowPitchM: 0.95,
          seatWidthM: 0.52,
          riserM: 0.1,
          rows: rows(0, 12, [
            [6, 'REGULAR'],
            [12, 'REGULAR'],
            [6, 'REGULAR'],
          ]),
        },
        {
          code: 'BALCONY',
          name: 'Balcony',
          floorLevel: 1,
          firstRowDistanceM: 14,
          rowPitchM: 1.0,
          seatWidthM: 0.55,
          startElevationM: 4.2,
          riserM: 0.45,
          rows: rows(12, 6, [
            [5, 'PREMIUM'],
            [12, 'PREMIUM'],
            [5, 'PREMIUM'],
          ]),
        },
      ],
      elements: [{ type: 'BALCONY_EDGE', box: { x: 0, y: 4.2, z: 13.3, w: 18, h: 1.0, d: 0.3 } }],
    },
    houseSeats: ['A1', 'A24'],
  },
  'the-lantern-theatre-bengaluru/Studio': {
    spec: {
      hall: { widthM: 12, depthM: 12, heightM: 6 },
      screen: { widthM: 7, heightM: 3, bottomElevationM: 1.0 },
      sections: [
        {
          code: 'MAIN',
          name: 'Studio',
          firstRowDistanceM: 3.5,
          rowPitchM: 1.0,
          seatWidthM: 0.55,
          riserM: 0.3,
          rows: rows(0, 7, [
            [5, 'REGULAR'],
            [6, 'PREMIUM'],
            [5, 'REGULAR'],
          ]),
        },
      ],
    },
    houseSeats: [],
  },
};

export function demoLayoutKey(venueSlug: string, hallName: string): string {
  return `${venueSlug}/${hallName}`;
}
