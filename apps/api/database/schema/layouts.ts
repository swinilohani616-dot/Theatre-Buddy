import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  type AnyPgColumn,
  smallint,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { bookings } from './bookings.js';
import { halls, seatCategories, shows } from './catalog.js';
import { timestamps, uuidv7Pk } from './columns.js';
import { users } from './identity.js';
import { seatHolds } from './reservations.js';

export const layoutStatus = pgEnum('layout_status', ['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export const seatType = pgEnum('seat_type', [
  'STANDARD',
  'RECLINER',
  'WHEELCHAIR_SPACE',
  'COMPANION',
]);
export const screenType = pgEnum('screen_type', ['FLAT', 'CURVED', 'IMAX']);
export const layoutElementType = pgEnum('layout_element_type', [
  'PILLAR',
  'WALL',
  'RAILING',
  'BALCONY_EDGE',
  'STAIRS',
  'EXIT',
]);
export const seatStatus = pgEnum('seat_status', ['AVAILABLE', 'HELD', 'BOOKED', 'BLOCKED']);

/**
 * A version of a hall's seating (docs/03 §4). Shows sell a specific version; once
 * published, its geometry is immutable (enforced by trigger), so tickets never point at
 * seats that moved. Lengths are metres (doublePrecision: well beyond millimetre accuracy).
 */
export const hallLayouts = pgTable(
  'hall_layouts',
  {
    id: uuidv7Pk(),
    hallId: uuid()
      .notNull()
      .references(() => halls.id),
    version: integer().notNull(),
    status: layoutStatus().notNull().default('DRAFT'),
    widthM: doublePrecision().notNull(),
    depthM: doublePrecision().notNull(),
    heightM: doublePrecision().notNull(),
    /** The admin's input; kept so a new version can start from it. */
    spec: jsonb().notNull(),
    /** SHA-256 of the generated geometry: cache key for 3D assets. */
    geometryHash: char({ length: 64 }).notNull(),
    seatCount: integer().notNull(),
    publishedAt: timestamp({ withTimezone: true }),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    unique('hall_layouts_hall_version_unique').on(t.hallId, t.version),
    check(
      'hall_layouts_dimensions_positive',
      sql`${t.widthM} > 0 AND ${t.depthM} > 0 AND ${t.heightM} > 0`,
    ),
  ],
);

export const screens = pgTable('screens', {
  id: uuidv7Pk(),
  layoutId: uuid()
    .notNull()
    .unique()
    .references(() => hallLayouts.id, { onDelete: 'cascade' }),
  screenType: screenType().notNull().default('FLAT'),
  widthM: doublePrecision().notNull(),
  heightM: doublePrecision().notNull(),
  bottomElevationM: doublePrecision().notNull(),
  curvatureRadiusM: doublePrecision(),
});

export const layoutSections = pgTable(
  'layout_sections',
  {
    id: uuidv7Pk(),
    layoutId: uuid()
      .notNull()
      .references(() => hallLayouts.id, { onDelete: 'cascade' }),
    code: varchar({ length: 20 }).notNull(),
    name: varchar({ length: 60 }).notNull(),
    floorLevel: smallint().notNull().default(0),
    sortOrder: smallint().notNull(),
  },
  (t) => [unique('layout_sections_layout_code_unique').on(t.layoutId, t.code)],
);

export const layoutRows = pgTable(
  'layout_rows',
  {
    id: uuidv7Pk(),
    layoutId: uuid()
      .notNull()
      .references(() => hallLayouts.id, { onDelete: 'cascade' }),
    sectionId: uuid()
      .notNull()
      .references(() => layoutSections.id, { onDelete: 'cascade' }),
    label: varchar({ length: 5 }).notNull(),
    sortOrder: smallint().notNull(),
    floorElevationM: doublePrecision().notNull(),
    zM: doublePrecision().notNull(),
    curveRadiusM: doublePrecision(),
  },
  (t) => [unique('layout_rows_layout_label_unique').on(t.layoutId, t.label)],
);

export const seats = pgTable(
  'seats',
  {
    id: uuidv7Pk(),
    layoutId: uuid()
      .notNull()
      .references(() => hallLayouts.id, { onDelete: 'cascade' }),
    sectionId: uuid()
      .notNull()
      .references(() => layoutSections.id, { onDelete: 'cascade' }),
    rowId: uuid()
      .notNull()
      .references(() => layoutRows.id, { onDelete: 'cascade' }),
    categoryId: uuid()
      .notNull()
      .references(() => seatCategories.id),
    seatNumber: smallint().notNull(),
    displayLabel: varchar({ length: 12 }).notNull(),
    seatIndexInRow: smallint().notNull(),
    segmentNo: smallint().notNull(),
    xM: doublePrecision().notNull(),
    yM: doublePrecision().notNull(),
    zM: doublePrecision().notNull(),
    rotationYDeg: doublePrecision().notNull().default(0),
    widthM: doublePrecision().notNull(),
    depthM: doublePrecision().notNull(),
    eyeHeightM: doublePrecision().notNull(),
    seatType: seatType().notNull().default('STANDARD'),
    isSellable: boolean().notNull().default(true),
    viewScore: smallint().notNull(),
    viewMetrics: jsonb().notNull(),
  },
  (t) => [
    unique('seats_layout_label_unique').on(t.layoutId, t.displayLabel),
    unique('seats_row_index_unique').on(t.rowId, t.seatIndexInRow),
    index('seats_layout_idx').on(t.layoutId),
    check('seats_size_positive', sql`${t.widthM} > 0 AND ${t.depthM} > 0`),
    check('seats_view_score_range', sql`${t.viewScore} BETWEEN 0 AND 100`),
  ],
);

export const layoutElements = pgTable('layout_elements', {
  id: uuidv7Pk(),
  layoutId: uuid()
    .notNull()
    .references(() => hallLayouts.id, { onDelete: 'cascade' }),
  elementType: layoutElementType().notNull(),
  /** { x, y, z, w, h, d }: centre x/z, floor y, size. */
  box: jsonb().notNull(),
  blocksView: boolean().notNull().default(true),
});

/**
 * Per-show seat inventory (docs/03 §6, docs/07): the single lockable record of who owns
 * a seat for a show. Created when sales open. `hold_id` references `seat_holds` (Phase 6),
 * `booking_id` references `bookings` (Phase 7b). The CHECKs forbid
 * impossible states such as HELD without a hold.
 */
export const showSeats = pgTable(
  'show_seats',
  {
    showId: uuid()
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    seatId: uuid()
      .notNull()
      .references(() => seats.id),
    categoryId: uuid()
      .notNull()
      .references(() => seatCategories.id),
    status: seatStatus().notNull().default('AVAILABLE'),
    holdId: uuid().references((): AnyPgColumn => seatHolds.id),
    heldUntil: timestamp({ withTimezone: true }),
    bookingId: uuid().references((): AnyPgColumn => bookings.id),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.showId, t.seatId] }),
    check(
      'show_seats_held_consistency',
      sql`(${t.status} = 'HELD') = (${t.holdId} IS NOT NULL AND ${t.heldUntil} IS NOT NULL)`,
    ),
    check(
      'show_seats_booked_consistency',
      sql`(${t.status} = 'BOOKED') = (${t.bookingId} IS NOT NULL)`,
    ),
    index('show_seats_expiry_idx')
      .on(t.heldUntil)
      .where(sql`${t.status} = 'HELD'`),
    index('show_seats_hold_idx')
      .on(t.holdId)
      .where(sql`${t.holdId} IS NOT NULL`),
  ],
);
