import { z } from 'zod';

/**
 * Seat layouts (docs/03 §4, docs/05). All lengths are metres in hall coordinates:
 * origin on the floor, centred under the screen; +x = audience's right; +y = up;
 * +z = away from the screen.
 */

export const SEAT_TYPES = ['STANDARD', 'RECLINER', 'WHEELCHAIR_SPACE', 'COMPANION'] as const;
export type SeatType = (typeof SEAT_TYPES)[number];

export const SCREEN_TYPES = ['FLAT', 'CURVED', 'IMAX'] as const;
export const ELEMENT_TYPES = [
  'PILLAR',
  'WALL',
  'RAILING',
  'BALCONY_EDGE',
  'STAIRS',
  'EXIT',
] as const;
export const LAYOUT_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;

/** Most seats one booking may contain (docs/01 A5). */
export const MAX_SEATS_PER_BOOKING = 10;

const metres = (min: number, max: number) => z.number().min(min).max(max);

// ---------------------------------------------------------------------------
// Layout spec: what an admin describes. The geometry package turns it into seats.
// ---------------------------------------------------------------------------

/** A run of identical seats between aisles. */
export const seatBlockSpecSchema = z.object({
  seats: z.number().int().min(1).max(40),
  /** Seat category code of the theatre, e.g. "PREMIUM". */
  category: z.string().regex(/^[A-Z][A-Z0-9_]{1,29}$/),
  seatType: z.enum(SEAT_TYPES).default('STANDARD'),
});
export type SeatBlockSpec = z.infer<typeof seatBlockSpecSchema>;

export const rowSpecSchema = z.object({
  label: z.string().regex(/^[A-Z]{1,3}$/, 'Row labels are 1–3 capital letters'),
  /** Blocks left to right (facing the screen); an aisle separates consecutive blocks. */
  blocks: z.array(seatBlockSpecSchema).min(1).max(6),
  /** Horizontal shift of the whole row, e.g. half a seat for staggered rows. */
  offsetXM: metres(-3, 3).default(0),
  /** Seat numbers that physically exist but are never sold (e.g. under the projector). */
  unsellableSeats: z.array(z.number().int().min(1)).max(40).default([]),
});
export type RowSpec = z.infer<typeof rowSpecSchema>;

export const sectionSpecSchema = z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9_]{0,19}$/),
  name: z.string().trim().min(1).max(60),
  floorLevel: z.number().int().min(0).max(2).default(0),
  /** Distance from the screen plane to the first row's seat centres. */
  firstRowDistanceM: metres(1.5, 80),
  /** Back-to-back distance between rows (about 1.0 standard, 1.6–1.8 recliners). */
  rowPitchM: metres(0.7, 3),
  /** Centre-to-centre seat width (about 0.55 standard, 0.9 recliners). */
  seatWidthM: metres(0.4, 1.5),
  aisleWidthM: metres(0.6, 4).default(1.2),
  /** Floor height of the first row, and how much each following row rises (the rake). */
  startElevationM: metres(0, 15).default(0),
  riserM: metres(0, 1).default(0),
  /** Rows curve around the screen when set (concentric arcs). */
  curveRadiusM: metres(5, 200).nullable().default(null),
  rows: z.array(rowSpecSchema).min(1).max(40),
});
export type SectionSpec = z.infer<typeof sectionSpecSchema>;

export const boxSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  d: z.number().positive(),
});
export type Box = z.infer<typeof boxSchema>;

export const elementSpecSchema = z.object({
  type: z.enum(ELEMENT_TYPES),
  /** Centre position (x, z), floor height y, and size (w along x, h tall, d along z). */
  box: boxSchema,
  blocksView: z.boolean().default(true),
});
export type ElementSpec = z.infer<typeof elementSpecSchema>;

export const screenSpecSchema = z.object({
  type: z.enum(SCREEN_TYPES).default('FLAT'),
  widthM: metres(2, 40),
  heightM: metres(1, 25),
  /** Height of the bottom edge of the picture above the floor at the screen. */
  bottomElevationM: metres(0, 10),
  curvatureRadiusM: metres(5, 200).nullable().default(null),
});
export type ScreenSpec = z.infer<typeof screenSpecSchema>;

export const layoutSpecSchema = z
  .object({
    hall: z.object({ widthM: metres(5, 100), depthM: metres(5, 150), heightM: metres(3, 40) }),
    screen: screenSpecSchema,
    sections: z.array(sectionSpecSchema).min(1).max(8),
    elements: z.array(elementSpecSchema).max(50).default([]),
  })
  .superRefine((spec, ctx) => {
    const codes = spec.sections.map((s) => s.code);
    if (new Set(codes).size !== codes.length) {
      ctx.addIssue({ code: 'custom', path: ['sections'], message: 'Section codes must be unique' });
    }
    const labels = spec.sections.flatMap((s) => s.rows.map((r) => r.label));
    if (new Set(labels).size !== labels.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['sections'],
        message: 'Row labels must be unique across the hall',
      });
    }
    if (spec.screen.widthM > spec.hall.widthM) {
      ctx.addIssue({
        code: 'custom',
        path: ['screen', 'widthM'],
        message: 'The screen is wider than the hall',
      });
    }
  });
export type LayoutSpec = z.infer<typeof layoutSpecSchema>;
export type LayoutSpecInput = z.input<typeof layoutSpecSchema>;

export const createLayoutSchema = z.object({ spec: layoutSpecSchema });

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

export const viewMetricsSchema = z.object({
  /** Eye to screen centre. */
  distanceM: z.number(),
  distanceInScreenWidths: z.number(),
  /** Angle the screen fills horizontally (bigger = more immersive). */
  horizontalViewingAngleDeg: z.number(),
  /** How far to the side of the screen's centre line (0 = dead centre). */
  offAxisDeg: z.number(),
  /** Looking up to the top of the screen (high = neck strain). */
  verticalAngleToTopDeg: z.number(),
  /** Share of the picture hidden by heads in front or pillars, 0–1. */
  obstruction: z.number().min(0).max(1),
});
export type ViewMetrics = z.infer<typeof viewMetricsSchema>;

export const layoutSeatSchema = z.object({
  id: z.string(),
  rowId: z.string(),
  sectionId: z.string(),
  categoryId: z.string(),
  label: z.string(),
  number: z.number().int(),
  indexInRow: z.number().int(),
  /** Seats in the same row and segment with consecutive indexes are adjacent (no aisle between). */
  segment: z.number().int(),
  type: z.enum(SEAT_TYPES),
  position: z.object({ x: z.number(), y: z.number(), z: z.number() }),
  rotationYDeg: z.number(),
  widthM: z.number(),
  depthM: z.number(),
  eyeHeightM: z.number(),
  sellable: z.boolean(),
  viewScore: z.number().int().min(0).max(100),
  viewMetrics: viewMetricsSchema,
});
export type LayoutSeat = z.infer<typeof layoutSeatSchema>;

export const layoutSchema = z.object({
  id: z.string(),
  hallId: z.string(),
  version: z.number().int(),
  geometryHash: z.string(),
  hall: z.object({ widthM: z.number(), depthM: z.number(), heightM: z.number() }),
  screen: z.object({
    type: z.enum(SCREEN_TYPES),
    widthM: z.number(),
    heightM: z.number(),
    bottomElevationM: z.number(),
    curvatureRadiusM: z.number().nullable(),
  }),
  sections: z.array(
    z.object({ id: z.string(), code: z.string(), name: z.string(), floorLevel: z.number().int() }),
  ),
  rows: z.array(
    z.object({
      id: z.string(),
      sectionId: z.string(),
      label: z.string(),
      sortOrder: z.number().int(),
      floorElevationM: z.number(),
      zM: z.number(),
    }),
  ),
  seats: z.array(layoutSeatSchema),
  elements: z.array(
    z.object({ type: z.enum(ELEMENT_TYPES), box: boxSchema, blocksView: z.boolean() }),
  ),
  categories: z.array(
    z.object({ id: z.string(), code: z.string(), name: z.string(), colorHex: z.string() }),
  ),
});
export type Layout = z.infer<typeof layoutSchema>;

/**
 * Compact seat states (docs/04 §5): A available, H held by someone, B booked, X blocked
 * or not for sale. (M, "held by me", is derived on the client from the user's own hold.)
 */
export const SEAT_STATE_CODES = ['A', 'H', 'B', 'X'] as const;
export type SeatStateCode = (typeof SEAT_STATE_CODES)[number];

export const seatMapSchema = z.object({
  showId: z.string(),
  layoutId: z.string(),
  version: z.number().int(),
  serverTime: z.string(),
  seats: z.array(z.tuple([z.string(), z.enum(SEAT_STATE_CODES)])),
});
export type SeatMap = z.infer<typeof seatMapSchema>;

export const createdLayoutSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  seatCount: z.number().int(),
});
