/**
 * Seat layouts for the Bengaluru halls in the catalog. No seat maps were read (booking-site
 * seat layouts are not public data), so these are BUILT from researched facts:
 *
 * SOURCED: seat totals for PVR Nexus Audi 1 (347, ad-sales listing) and PVR Superplex ICE
 *   (237, BusinessWorld); Director's Cut total 243 over 5 audis and its 750 mm-wide recliners
 *   with 1.2 m legroom (South First / PTI); class names per chain (PVR Classic / Prime /
 *   Recliner, INOX Silver / Gold / Recliner, single-screen stalls and balcony).
 * ASSUMED: every other seat count, row letters, block widths, aisles, wheelchair spaces and all
 *   hall dimensions, following the typical PVR INOX pattern noted in the research: a Classic
 *   band at the front, a larger Prime band in the middle and 1–2 recliner rows at the back, in
 *   three blocks with two aisles. Rows are lettered from the screen (A = front row), skipping
 *   I and O as Indian booking sites usually do. Balcony rows use doubled letters (AA, BB…).
 *
 * Dimensions keep the platform's conventions: ~0.55 m standard seats at ~1.0 m row pitch,
 * 1.2 m aisles, recliners ~0.9 m wide at ~1.75 m pitch.
 */
import type { LayoutSpecInput } from '@theatre-buddy/contracts';

export interface HallLayout {
  spec: LayoutSpecInput;
  /** Seats the cinema holds back for every show (house quota), shown as unavailable. */
  houseSeats: string[];
}

type SeatType = 'STANDARD' | 'RECLINER' | 'WHEELCHAIR_SPACE' | 'COMPANION';
/** [seats, category code, seat type]. */
type Block = [number, string, SeatType?];

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O

/** Labels for `count` rows starting at letter index `from`; `doubled` gives AA, BB, … */
function labels(from: number, count: number, doubled = false): string[] {
  return Array.from({ length: count }, (_, i) => {
    const letter = LETTERS[from + i]!;
    return doubled ? letter + letter : letter;
  });
}

function row(label: string, blocks: Block[]) {
  return {
    label,
    blocks: blocks.map(([seats, category, seatType]) => ({
      seats,
      category,
      ...(seatType && seatType !== 'STANDARD' && { seatType }),
    })),
  };
}

interface Band {
  code: string;
  name: string;
  rows: { label: string; blocks: Block[] }[];
  pitchM: number;
  seatWidthM: number;
  riserM: number;
  aisleWidthM?: number;
}

/**
 * Stacks bands (Classic, Prime, Recliner…) one behind the other on one continuous raked floor.
 * With `curveRadiusM`, every band's rows are arcs around the same centre, like a curved IMAX
 * auditorium.
 */
function stadium(input: {
  firstRowDistanceM: number;
  startElevationM?: number;
  curveRadiusM?: number;
  bands: Band[];
}) {
  let z = input.firstRowDistanceM;
  let y = input.startElevationM ?? 0;
  let previous: Band | null = null;
  return input.bands.map((band) => {
    if (previous) {
      z += Math.max(previous.pitchM, band.pitchM);
      y += band.riserM;
    }
    const section = {
      code: band.code,
      name: band.name,
      firstRowDistanceM: round(z),
      rowPitchM: band.pitchM,
      seatWidthM: band.seatWidthM,
      ...(band.aisleWidthM && { aisleWidthM: band.aisleWidthM }),
      startElevationM: round(y),
      riserM: band.riserM,
      ...(input.curveRadiusM && {
        curveRadiusM: round(input.curveRadiusM + (z - input.firstRowDistanceM)),
      }),
      rows: band.rows.map((r) => row(r.label, r.blocks)),
    };
    z += (band.rows.length - 1) * band.pitchM;
    y += (band.rows.length - 1) * band.riserM;
    previous = band;
    return section;
  });
}

const round = (value: number) => Math.round(value * 1000) / 1000;

/** Rows with the same blocks. */
const same = (rowLabels: string[], blocks: Block[]) =>
  rowLabels.map((label) => ({ label, blocks }));

const STD = { pitchM: 1.0, seatWidthM: 0.55 };
const RECL = { pitchM: 1.75, seatWidthM: 0.9 };

/** Standard PVR / INOX audi: front band, middle band, recliner row(s) at the back. */
function multiplexAudi(input: {
  front: { code: string; name: string; rows: { label: string; blocks: Block[] }[] };
  middle: { code: string; name: string; rows: { label: string; blocks: Block[] }[] };
  back: { code: string; name: string; rows: { label: string; blocks: Block[] }[] };
  hall: { widthM: number; depthM: number; heightM: number };
  screen: LayoutSpecInput['screen'];
  firstRowDistanceM: number;
  curveRadiusM?: number;
  riserM?: number;
}): LayoutSpecInput {
  const riser = input.riserM ?? 0.3;
  return {
    hall: input.hall,
    screen: input.screen,
    sections: stadium({
      firstRowDistanceM: input.firstRowDistanceM,
      ...(input.curveRadiusM && { curveRadiusM: input.curveRadiusM }),
      bands: [
        { ...input.front, ...STD, riserM: riser * 0.6 },
        { ...input.middle, ...STD, pitchM: 1.05, riserM: riser },
        { ...input.back, ...RECL, riserM: riser + 0.1 },
      ],
    }),
  };
}

const WC: SeatType = 'WHEELCHAIR_SPACE';
const R: SeatType = 'RECLINER';

// ---------------------------------------------------------------------------
// Halls, keyed "<cinema id>/<hall name>"
// ---------------------------------------------------------------------------

export const BENGALURU_LAYOUTS: Record<string, HallLayout> = {
  // PVR Nexus IMAX: seat count unknown; Indian mall IMAX halls are 250–350 seats with a steep
  // rake (research note). Curved IMAX screen, curved rows; 13 Prime rows, 1 recliner row.
  'pvr-nexus-koramangala/IMAX': {
    spec: {
      hall: { widthM: 26, depthM: 27, heightM: 15 },
      screen: {
        type: 'IMAX',
        widthM: 21,
        heightM: 11.5,
        bottomElevationM: 1.2,
        curvatureRadiusM: 40,
      },
      sections: stadium({
        firstRowDistanceM: 5.5,
        curveRadiusM: 34,
        bands: [
          {
            code: 'PRIME',
            name: 'Prime',
            ...STD,
            pitchM: 1.05,
            riserM: 0.38,
            rows: [
              {
                label: 'A',
                blocks: [
                  [2, 'PRIME', WC],
                  [16, 'PRIME'],
                  [2, 'PRIME', WC],
                ],
              },
              ...same(labels(1, 12), [
                [5, 'PRIME'],
                [14, 'PRIME'],
                [5, 'PRIME'],
              ]),
            ],
          },
          {
            code: 'RECLINER',
            name: 'Recliner',
            ...RECL,
            riserM: 0.5,
            rows: same(
              ['P'],
              [
                [4, 'RECLINER', R],
                [8, 'RECLINER', R],
                [4, 'RECLINER', R],
              ],
            ),
          },
        ],
      }),
    },
    houseSeats: ['P1', 'P2'],
  },
  // PVR Nexus Audi 1: 347 seats (SOURCED: ad-sales listing, screen code KN01_Audi 1).
  'pvr-nexus-koramangala/Audi 1': {
    spec: multiplexAudi({
      hall: { widthM: 19, depthM: 22, heightM: 9 },
      screen: { widthM: 14, heightM: 6, bottomElevationM: 1.1 },
      firstRowDistanceM: 4.5,
      front: {
        code: 'CLASSIC',
        name: 'Classic',
        rows: [
          {
            label: 'A',
            blocks: [
              [2, 'CLASSIC', WC],
              [18, 'CLASSIC'],
              [2, 'CLASSIC', WC],
            ],
          },
          ...same(labels(1, 4), [
            [5, 'CLASSIC'],
            [14, 'CLASSIC'],
            [5, 'CLASSIC'],
          ]),
        ],
      },
      middle: {
        code: 'PRIME',
        name: 'Prime',
        rows: same(labels(5, 9), [
          [5, 'PRIME'],
          [14, 'PRIME'],
          [5, 'PRIME'],
        ]),
      },
      back: {
        code: 'RECLINER',
        name: 'Recliner',
        rows: same(
          ['Q'],
          [
            [4, 'RECLINER', R],
            [5, 'RECLINER', R],
            [4, 'RECLINER', R],
          ],
        ),
      },
    }),
    houseSeats: ['Q1'],
  },
  // 4DX: motion seats installed in benches of four (research note); halls usually 100–150
  // seats. Assumed 8 rows of 4 benches; no wheelchair space among motion seats.
  'pvr-nexus-koramangala/4DX': {
    spec: fourDx(),
    houseSeats: ['H1'],
  },
  // PVR GOLD: all-recliner luxury audi, typically 30–50 seats, couples' pairs with side
  // tables (assumed): 4 rows of five pairs; the narrow "aisles" are the side tables.
  'pvr-nexus-koramangala/GOLD': {
    spec: luxuryPairs({ code: 'GOLD_RECLINER', name: 'Gold Recliner', rows: 4, pairs: 5 }),
    houseSeats: ['D1'],
  },

  // PVR Superplex ICE: 237 seats in Classic, Prime and Recliner (SOURCED: BusinessWorld).
  // ICE adds LED panels on the side walls; the picture itself is a normal flat screen.
  'pvr-superplex-forum-kanakapura/ICE': {
    spec: multiplexAudi({
      hall: { widthM: 17, depthM: 20, heightM: 9 },
      screen: { widthM: 13, heightM: 5.5, bottomElevationM: 1.1 },
      firstRowDistanceM: 4.5,
      front: {
        code: 'CLASSIC',
        name: 'Classic',
        rows: [
          {
            label: 'A',
            blocks: [
              [2, 'CLASSIC', WC],
              [11, 'CLASSIC'],
              [2, 'CLASSIC', WC],
            ],
          },
          ...same(labels(1, 2), [
            [4, 'CLASSIC'],
            [12, 'CLASSIC'],
            [4, 'CLASSIC'],
          ]),
        ],
      },
      middle: {
        code: 'PRIME',
        name: 'Prime',
        rows: same(labels(3, 8), [
          [4, 'PRIME'],
          [12, 'PRIME'],
          [4, 'PRIME'],
        ]),
      },
      back: {
        code: 'RECLINER',
        name: 'Recliner',
        rows: same(
          ['M', 'N'],
          [
            [3, 'RECLINER', R],
            [5, 'RECLINER', R],
            [3, 'RECLINER', R],
          ],
        ),
      },
    }),
    houseSeats: ['N1'],
  },
  'pvr-superplex-forum-kanakapura/4DX': {
    spec: fourDx(),
    houseSeats: ['H1'],
  },
  // P[XL]: PVR's premium large format, wall-to-wall laser screen (SOURCED name / formats);
  // size assumed in the 250–350 range of PLF halls: 12 Prime rows, 2 recliner rows.
  'pvr-superplex-forum-kanakapura/P[XL]': {
    spec: {
      hall: { widthM: 22, depthM: 25, heightM: 12 },
      screen: {
        type: 'CURVED',
        widthM: 20,
        heightM: 8.5,
        bottomElevationM: 1.2,
        curvatureRadiusM: 45,
      },
      sections: stadium({
        firstRowDistanceM: 5.5,
        bands: [
          {
            code: 'PRIME',
            name: 'Prime',
            ...STD,
            pitchM: 1.05,
            riserM: 0.33,
            rows: [
              {
                label: 'A',
                blocks: [
                  [2, 'PRIME', WC],
                  [16, 'PRIME'],
                  [2, 'PRIME', WC],
                ],
              },
              ...same(labels(1, 11), [
                [5, 'PRIME'],
                [14, 'PRIME'],
                [5, 'PRIME'],
              ]),
            ],
          },
          {
            code: 'RECLINER',
            name: 'Recliner',
            ...RECL,
            riserM: 0.45,
            rows: same(
              ['N', 'P'],
              [
                [4, 'RECLINER', R],
                [8, 'RECLINER', R],
                [4, 'RECLINER', R],
              ],
            ),
          },
        ],
      }),
    },
    houseSeats: ['P1', 'P16'],
  },
  // LUXE: all-recliner luxury audi (3 at this site, SOURCED); 40–70 seats typical (assumed):
  // 5 rows of 12 in two blocks either side of a centre aisle.
  'pvr-superplex-forum-kanakapura/LUXE 1': {
    spec: {
      hall: { widthM: 14, depthM: 15, heightM: 7 },
      screen: { widthM: 10, heightM: 4.2, bottomElevationM: 1.0 },
      sections: stadium({
        firstRowDistanceM: 4.5,
        bands: [
          {
            code: 'LUXE',
            name: 'Luxe Recliner',
            ...RECL,
            riserM: 0.4,
            rows: same(labels(0, 5), [
              [6, 'LUXE_RECLINER', R],
              [6, 'LUXE_RECLINER', R],
            ]),
          },
        ],
      }),
    },
    houseSeats: ['E1'],
  },

  // INOX Mantri Square IMAX (IMAX listing SOURCED; size assumed like the Nexus IMAX).
  // INOX names its classes Silver / Gold / Recliner.
  'inox-mantri-square/IMAX': {
    spec: {
      hall: { widthM: 26, depthM: 27, heightM: 15 },
      screen: {
        type: 'IMAX',
        widthM: 21,
        heightM: 11.5,
        bottomElevationM: 1.2,
        curvatureRadiusM: 40,
      },
      sections: stadium({
        firstRowDistanceM: 5.5,
        curveRadiusM: 34,
        bands: [
          {
            code: 'SILVER',
            name: 'Silver',
            ...STD,
            riserM: 0.3,
            rows: [
              {
                label: 'A',
                blocks: [
                  [2, 'SILVER', WC],
                  [16, 'SILVER'],
                  [2, 'SILVER', WC],
                ],
              },
              ...same(labels(1, 3), [
                [5, 'SILVER'],
                [14, 'SILVER'],
                [5, 'SILVER'],
              ]),
            ],
          },
          {
            code: 'GOLD',
            name: 'Gold',
            ...STD,
            pitchM: 1.05,
            riserM: 0.4,
            rows: same(labels(4, 9), [
              [5, 'GOLD'],
              [14, 'GOLD'],
              [5, 'GOLD'],
            ]),
          },
          {
            code: 'RECLINER',
            name: 'Recliner',
            ...RECL,
            riserM: 0.5,
            rows: same(
              ['P'],
              [
                [4, 'RECLINER', R],
                [8, 'RECLINER', R],
                [4, 'RECLINER', R],
              ],
            ),
          },
        ],
      }),
    },
    houseSeats: ['P1', 'P2'],
  },
  // A standard INOX audi with laser projection (LASER-tagged showtimes SOURCED; size assumed).
  'inox-mantri-square/LASER Audi': {
    spec: multiplexAudi({
      hall: { widthM: 15, depthM: 17, heightM: 8 },
      screen: { widthM: 11, heightM: 4.6, bottomElevationM: 1.1 },
      firstRowDistanceM: 4.2,
      front: {
        code: 'SILVER',
        name: 'Silver',
        rows: [
          {
            label: 'A',
            blocks: [
              [2, 'SILVER', WC],
              [12, 'SILVER'],
              [2, 'SILVER', WC],
            ],
          },
          ...same(labels(1, 2), [
            [4, 'SILVER'],
            [10, 'SILVER'],
            [4, 'SILVER'],
          ]),
        ],
      },
      middle: {
        code: 'GOLD',
        name: 'Gold',
        rows: same(labels(3, 6), [
          [4, 'GOLD'],
          [10, 'GOLD'],
          [4, 'GOLD'],
        ]),
      },
      back: {
        code: 'RECLINER',
        name: 'Recliner',
        rows: same(
          ['K'],
          [
            [3, 'RECLINER', R],
            [6, 'RECLINER', R],
            [3, 'RECLINER', R],
          ],
        ),
      },
    }),
    houseSeats: ['K1'],
  },

  // PVR Orion Audi 1: the largest screen; the mall says 100–300 seats per screen (SOURCED
  // range); ~280 assumed (research guessed up to 300).
  'pvr-orion-mall/Audi 1': {
    spec: multiplexAudi({
      hall: { widthM: 18, depthM: 21, heightM: 9 },
      screen: { widthM: 14, heightM: 6, bottomElevationM: 1.1 },
      firstRowDistanceM: 4.5,
      front: {
        code: 'CLASSIC',
        name: 'Classic',
        rows: [
          {
            label: 'A',
            blocks: [
              [2, 'CLASSIC', WC],
              [16, 'CLASSIC'],
              [2, 'CLASSIC', WC],
            ],
          },
          ...same(labels(1, 3), [
            [5, 'CLASSIC'],
            [12, 'CLASSIC'],
            [5, 'CLASSIC'],
          ]),
        ],
      },
      middle: {
        code: 'PRIME',
        name: 'Prime',
        rows: same(labels(4, 8), [
          [5, 'PRIME'],
          [12, 'PRIME'],
          [5, 'PRIME'],
        ]),
      },
      back: {
        code: 'RECLINER',
        name: 'Recliner',
        rows: same(
          ['N'],
          [
            [4, 'RECLINER', R],
            [6, 'RECLINER', R],
            [4, 'RECLINER', R],
          ],
        ),
      },
    }),
    houseSeats: ['N1'],
  },
  // A smaller Orion audi (~150 seats, assumed).
  'pvr-orion-mall/Audi 2': {
    spec: multiplexAudi({
      hall: { widthM: 13, depthM: 15, heightM: 7 },
      screen: { widthM: 9.5, heightM: 4, bottomElevationM: 1.0 },
      firstRowDistanceM: 4,
      front: {
        code: 'CLASSIC',
        name: 'Classic',
        rows: [
          {
            label: 'A',
            blocks: [
              [1, 'CLASSIC', WC],
              [12, 'CLASSIC'],
              [1, 'CLASSIC', WC],
            ],
          },
          ...same(labels(1, 2), [
            [3, 'CLASSIC'],
            [10, 'CLASSIC'],
            [3, 'CLASSIC'],
          ]),
        ],
      },
      middle: {
        code: 'PRIME',
        name: 'Prime',
        rows: same(labels(3, 5), [
          [3, 'PRIME'],
          [10, 'PRIME'],
          [3, 'PRIME'],
        ]),
      },
      back: {
        code: 'RECLINER',
        name: 'Recliner',
        rows: same(
          ['J'],
          [
            [2, 'RECLINER', R],
            [6, 'RECLINER', R],
            [2, 'RECLINER', R],
          ],
        ),
      },
    }),
    houseSeats: ['J1'],
  },

  // INOX INSIGNIA: all-recliner luxury audi (3 at Mall of Asia, SOURCED); 40–70 seats
  // typical, pairs with side tables (assumed).
  'inox-megaplex-mall-of-asia/INSIGNIA 1': {
    spec: luxuryPairs({ code: 'INSIGNIA_RECLINER', name: 'Insignia Recliner', rows: 5, pairs: 5 }),
    houseSeats: ['E1'],
  },
  // One of the nine "premiere" audis with plush recliners in the last row (SOURCED); size
  // assumed (1,997 seats over 14 screens).
  'inox-megaplex-mall-of-asia/Audi 1': {
    spec: multiplexAudi({
      hall: { widthM: 15, depthM: 17, heightM: 8 },
      screen: { widthM: 11, heightM: 4.6, bottomElevationM: 1.1 },
      firstRowDistanceM: 4.2,
      front: {
        code: 'SILVER',
        name: 'Silver',
        rows: [
          {
            label: 'A',
            blocks: [
              [2, 'SILVER', WC],
              [12, 'SILVER'],
              [2, 'SILVER', WC],
            ],
          },
          ...same(labels(1, 2), [
            [4, 'SILVER'],
            [10, 'SILVER'],
            [4, 'SILVER'],
          ]),
        ],
      },
      middle: {
        code: 'GOLD',
        name: 'Gold',
        rows: same(labels(3, 6), [
          [4, 'GOLD'],
          [10, 'GOLD'],
          [4, 'GOLD'],
        ]),
      },
      back: {
        code: 'RECLINER',
        name: 'Recliner',
        rows: same(
          ['K'],
          [
            [3, 'RECLINER', R],
            [6, 'RECLINER', R],
            [3, 'RECLINER', R],
          ],
        ),
      },
    }),
    houseSeats: ['K1'],
  },

  // PVR Director's Cut: 243 seats over 5 audis, all leather recliners 750 mm wide with 1.2 m
  // legroom (SOURCED); the per-audi split (51, 48, 48, 48, 48) is assumed.
  'pvr-directors-cut-rex-walk/Audi 1': {
    spec: directorsCut([
      [
        'A',
        [
          [6, 'RECLINER', R],
          [6, 'RECLINER', R],
        ],
      ],
      [
        'B',
        [
          [6, 'RECLINER', R],
          [7, 'RECLINER', R],
        ],
      ],
      [
        'C',
        [
          [6, 'RECLINER', R],
          [7, 'RECLINER', R],
        ],
      ],
      [
        'D',
        [
          [6, 'RECLINER', R],
          [7, 'RECLINER', R],
        ],
      ],
    ]),
    houseSeats: ['D13'],
  },
  'pvr-directors-cut-rex-walk/Audi 2': {
    spec: directorsCut(
      labels(0, 4).map((l): [string, Block[]] => [
        l,
        [
          [6, 'RECLINER', R],
          [6, 'RECLINER', R],
        ],
      ]),
    ),
    houseSeats: ['D12'],
  },

  // Cinépolis VIP: all-recliner, typically 30–60 seats (assumed), in pairs.
  'cinepolis-vip-lulu-global-mall/VIP 1': {
    spec: luxuryPairs({ code: 'VIP_RECLINER', name: 'VIP Recliner', rows: 4, pairs: 5 }),
    houseSeats: ['D1'],
  },

  // Generic PVR audi (no per-screen data found; assumed ~190 seats).
  'pvr-vr-whitefield/Audi 1': {
    spec: multiplexAudi({
      hall: { widthM: 15, depthM: 17, heightM: 8 },
      screen: { widthM: 11, heightM: 4.6, bottomElevationM: 1.1 },
      firstRowDistanceM: 4.2,
      front: {
        code: 'CLASSIC',
        name: 'Classic',
        rows: [
          {
            label: 'A',
            blocks: [
              [2, 'CLASSIC', WC],
              [12, 'CLASSIC'],
              [2, 'CLASSIC', WC],
            ],
          },
          ...same(labels(1, 2), [
            [4, 'CLASSIC'],
            [10, 'CLASSIC'],
            [4, 'CLASSIC'],
          ]),
        ],
      },
      middle: {
        code: 'PRIME',
        name: 'Prime',
        rows: same(labels(3, 6), [
          [4, 'PRIME'],
          [10, 'PRIME'],
          [4, 'PRIME'],
        ]),
      },
      back: {
        code: 'RECLINER',
        name: 'Recliner',
        rows: same(
          ['K'],
          [
            [3, 'RECLINER', R],
            [6, 'RECLINER', R],
            [3, 'RECLINER', R],
          ],
        ),
      },
    }),
    houseSeats: ['K1'],
  },

  // Santosh, K.G. Road: a 1970s single screen. 1,000 seats with a balcony is typical for that
  // era and street but NOT confirmed (assumed): stalls A–V (front and rear stalls) under a
  // balcony AA–HH. Older, flatter stalls floor; no wheelchair space (none advertised).
  'santosh-gandhinagar/Screen 1': {
    spec: singleScreen({
      hall: { widthM: 24, depthM: 27, heightM: 14 },
      screen: { widthM: 15, heightM: 6.5, bottomElevationM: 2.0 },
      stalls: [
        {
          code: 'FRONT_STALL',
          name: 'Front Stall',
          rows: same(labels(0, 8), [
            [8, 'FRONT_STALL'],
            [20, 'FRONT_STALL'],
            [8, 'FRONT_STALL'],
          ]),
        },
        {
          code: 'REAR_STALL',
          name: 'Rear Stall',
          rows: same(labels(8, 12), [
            [8, 'REAR_STALL'],
            [20, 'REAR_STALL'],
            [8, 'REAR_STALL'],
          ]),
        },
      ],
      balcony: same(labels(0, 8, true), [
        [8, 'BALCONY'],
        [19, 'BALCONY'],
        [8, 'BALCONY'],
      ]),
      balconyFirstRowM: 16,
      balconyElevationM: 5,
    }),
    houseSeats: ['AA1', 'AA35'],
  },
  // Kamakhya, Banashankari: an upgraded single screen (4K, Dolby Atmos, 3D per its listing
  // name, SOURCED); ~800 seats, Gold stalls and a balcony (assumed). Ramp-side wheelchair
  // spaces at the back of the stalls (assumed).
  'kamakhya-banashankari/Screen 1': {
    spec: singleScreen({
      hall: { widthM: 22, depthM: 26, heightM: 13 },
      screen: { widthM: 14, heightM: 6, bottomElevationM: 1.8 },
      stalls: [
        {
          code: 'GOLD',
          name: 'Gold',
          rows: [
            ...same(labels(0, 17), [
              [8, 'GOLD'],
              [16, 'GOLD'],
              [8, 'GOLD'],
            ]),
            {
              label: 'T',
              blocks: [
                [2, 'GOLD', WC],
                [28, 'GOLD'],
                [2, 'GOLD', WC],
              ],
            },
          ],
        },
      ],
      balcony: same(labels(0, 7, true), [
        [8, 'BALCONY'],
        [16, 'BALCONY'],
        [8, 'BALCONY'],
      ]),
      balconyFirstRowM: 15.5,
      balconyElevationM: 4.6,
    }),
    houseSeats: ['AA1', 'AA32'],
  },
};

/** 4DX: 8 rows × 4 benches of 4 motion seats, wider seats and pitch, short gaps between benches. */
function fourDx(): LayoutSpecInput {
  return {
    hall: { widthM: 14, depthM: 16, heightM: 8 },
    screen: { widthM: 11, heightM: 4.6, bottomElevationM: 1.2 },
    sections: stadium({
      firstRowDistanceM: 4.5,
      bands: [
        {
          code: 'MOTION',
          name: '4DX',
          pitchM: 1.25,
          seatWidthM: 0.6,
          aisleWidthM: 0.7,
          riserM: 0.35,
          rows: same(labels(0, 8), [
            [4, 'SEAT_4DX'],
            [4, 'SEAT_4DX'],
            [4, 'SEAT_4DX'],
            [4, 'SEAT_4DX'],
          ]),
        },
      ],
    }),
  };
}

/** Luxury all-recliner audi: rows of couples' pairs separated by side tables (0.6 m gaps). */
function luxuryPairs(input: {
  code: string;
  name: string;
  rows: number;
  pairs: number;
}): LayoutSpecInput {
  const pair: Block = [2, input.code, R];
  return {
    hall: { widthM: 14, depthM: 13, heightM: 7 },
    screen: { widthM: 9.5, heightM: 4, bottomElevationM: 1.0 },
    sections: stadium({
      firstRowDistanceM: 4.5,
      bands: [
        {
          code: 'LOUNGE',
          name: input.name,
          ...RECL,
          pitchM: 1.85,
          aisleWidthM: 0.6,
          riserM: 0.45,
          rows: same(
            labels(0, input.rows),
            Array.from({ length: input.pairs }, () => pair),
          ),
        },
      ],
    }),
  };
}

/** Director's Cut: 0.8 m centre-to-centre recliners (750 mm seats) at 2.1 m pitch (1.2 m legroom). */
function directorsCut(rows: [string, Block[]][]): LayoutSpecInput {
  return {
    hall: { widthM: 13, depthM: 14, heightM: 7 },
    screen: { widthM: 9, heightM: 3.8, bottomElevationM: 1.0 },
    sections: [
      {
        code: 'RECLINERS',
        name: 'Recliner',
        firstRowDistanceM: 4.5,
        rowPitchM: 2.1,
        seatWidthM: 0.8,
        riserM: 0.45,
        rows: rows.map(([label, blocks]) => row(label, blocks)),
      },
    ],
  };
}

/** Single screen: near-flat stalls under a raked balcony on the first floor. */
function singleScreen(input: {
  hall: { widthM: number; depthM: number; heightM: number };
  screen: LayoutSpecInput['screen'];
  stalls: { code: string; name: string; rows: { label: string; blocks: Block[] }[] }[];
  balcony: { label: string; blocks: Block[] }[];
  balconyFirstRowM: number;
  balconyElevationM: number;
}): LayoutSpecInput {
  const stalls = stadium({
    firstRowDistanceM: 5,
    bands: input.stalls.map((band) => ({ ...band, pitchM: 0.95, seatWidthM: 0.52, riserM: 0.08 })),
  });
  return {
    hall: input.hall,
    screen: input.screen,
    sections: [
      ...stalls,
      {
        code: 'BALCONY',
        name: 'Balcony',
        floorLevel: 1,
        firstRowDistanceM: input.balconyFirstRowM,
        rowPitchM: 1.0,
        seatWidthM: 0.55,
        startElevationM: input.balconyElevationM,
        riserM: 0.42,
        rows: input.balcony.map((r) => row(r.label, r.blocks)),
      },
    ],
    elements: [
      {
        type: 'BALCONY_EDGE',
        box: {
          x: 0,
          y: input.balconyElevationM,
          z: input.balconyFirstRowM - 0.7,
          w: input.hall.widthM - 2,
          h: 1.0,
          d: 0.3,
        },
      },
    ],
  };
}

export function hallLayoutKey(cinemaId: string, hallName: string): string {
  return `${cinemaId}/${hallName}`;
}
