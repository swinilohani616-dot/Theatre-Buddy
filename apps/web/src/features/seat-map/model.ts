import type {
  Layout,
  LayoutSeat,
  Money,
  SeatMap,
  SeatStateCode,
  ShowDetail,
} from '@theatre-buddy/contracts';
import { categoryTones, TONE_HEX } from './seat-tones';

/**
 * The seat map's view model: layout geometry + live states + prices, combined once per
 * update so rendering components stay simple. Pure functions, unit tested.
 */

export interface MapSeat {
  id: string;
  label: string;
  rowLabel: string;
  number: number;
  rowId: string;
  indexInRow: number;
  segment: number;
  /** Plan position in metres: x across the hall, z away from the screen. */
  x: number;
  z: number;
  /**
   * Where the seat is drawn on the 2D plan. Equal to `z` on the main floor; upper floors
   * (balconies) are drawn as their own band below the floor beneath them, because in a
   * pure top-down view they would sit on top of the stalls.
   */
  planZ: number;
  floorLevel: number;
  rotationYDeg: number;
  widthM: number;
  type: LayoutSeat['type'];
  categoryId: string;
  categoryName: string;
  colorHex: string;
  price: Money | null;
  /** A available, H held by someone else, B booked, X not for sale, M reserved by me. */
  state: MapSeatState;
  viewScore: number;
  distanceM: number;
}

/**
 * Seat states on the map: the server's codes plus `M`, "reserved by me", derived on the
 * client by merging the customer's own hold (docs/04 §12).
 */
export type MapSeatState = SeatStateCode | 'M';

const NO_SEATS: ReadonlySet<string> = new Set();

export interface MapRow {
  id: string;
  label: string;
  /** Seats left to right. */
  seats: MapSeat[];
}

/** A pillar, wall or balcony edge as drawn on the plan. */
export interface PlanElement {
  type: Layout['elements'][number]['type'];
  x: number;
  planZ: number;
  w: number;
  d: number;
}

/** Heading for an upper-floor band, e.g. "Balcony". */
export interface FloorBand {
  floorLevel: number;
  label: string;
  /** Plan z of the band's heading. */
  planZ: number;
}

/** Space left between floors on the plan, in metres. */
export const FLOOR_GAP_M = 2.2;

/** One seat category within a price-class band. */
export interface PriceClass {
  categoryId: string;
  name: string;
  colorHex: string;
  price: Money | null;
  /** Seats of this category in the band. */
  seats: number;
}

/**
 * A run of consecutive rows (front to back, same floor) whose seats are mostly one category:
 * the seat page draws a price heading such as "₹350 Premium" over each band (booking-site
 * convention). Rows that mix categories list every category in the band.
 */
export interface PriceClassBand {
  /** Categories in the band, the dominant one first. */
  classes: PriceClass[];
  rowIds: string[];
  floorLevel: number;
  /** Horizontal extent of the band's seats (metres). */
  minX: number;
  maxX: number;
  /** Plan z of the band's heading, just behind its back row. */
  headingZ: number;
}

/** Extra plan space between price-class bands, so each heading has room (seat page only). */
export const PRICE_CLASS_GAP_M = 1;

export interface SeatModelOptions {
  /**
   * Open a gap of this many metres between price-class bands on the 2D plan. Only `planZ`
   * moves; the real geometry (`z`, the 3D view, view metrics) is untouched. Default 0.
   */
  priceClassGapM?: number;
}

export interface SeatModel {
  seats: MapSeat[];
  elements: PlanElement[];
  floorBands: FloorBand[];
  /** Price-class bands, front to back. */
  priceClasses: PriceClassBand[];
  byId: Map<string, MapSeat>;
  rows: MapRow[];
  /** Plan bounds in metres, including the screen. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  screenWidthM: number;
  screenCurvatureRadiusM: number | null;
}

export function buildSeatModel(
  layout: Layout,
  seatMap: SeatMap | undefined,
  prices: ShowDetail['prices'],
  /** Seats held by the customer's own hold: shown as `M` instead of `H`. */
  mine: ReadonlySet<string> = NO_SEATS,
  options: SeatModelOptions = {},
): SeatModel {
  const states = new Map(seatMap?.seats ?? []);
  const categories = new Map(layout.categories.map((c) => [c.id, c]));
  const priceByCategory = new Map(prices.map((p) => [p.id, p.price]));
  const rowLabels = new Map(layout.rows.map((r) => [r.id, r.label]));
  const floorOf = new Map(layout.sections.map((s) => [s.id, s.floorLevel]));

  const seats: MapSeat[] = layout.seats.map((s) => {
    const category = categories.get(s.categoryId);
    return {
      id: s.id,
      label: s.label,
      rowLabel: rowLabels.get(s.rowId) ?? '',
      number: s.number,
      rowId: s.rowId,
      indexInRow: s.indexInRow,
      segment: s.segment,
      x: s.position.x,
      z: s.position.z,
      planZ: s.position.z,
      floorLevel: floorOf.get(s.sectionId) ?? 0,
      rotationYDeg: s.rotationYDeg,
      widthM: s.widthM,
      type: s.type,
      categoryId: s.categoryId,
      categoryName: category?.name ?? '',
      colorHex: category?.colorHex ?? '#B9B0C4',
      price: priceByCategory.get(s.categoryId) ?? null,
      // Seats missing from the show's inventory, unsellable seats, and seats with no
      // price are never offered.
      state:
        !s.sellable || !priceByCategory.has(s.categoryId)
          ? 'X'
          : mine.has(s.id) && states.get(s.id) !== 'B' && states.get(s.id) !== 'X'
            ? 'M'
            : (states.get(s.id) ?? 'X'),
      viewScore: s.viewScore,
      distanceM: s.viewMetrics.distanceM,
    };
  });

  // Seats take the shared stage colour for their category, so the 2D map and the 3D view
  // agree (seat-tones.ts). A category's own colour stays on the category for admin forms.
  const tones = categoryTones(seats);
  for (const seat of seats) {
    const tone = tones.get(seat.categoryId);
    if (tone) seat.colorHex = TONE_HEX[tone];
  }

  const rowsById = new Map<string, MapSeat[]>();
  for (const seat of seats) {
    const list = rowsById.get(seat.rowId) ?? [];
    list.push(seat);
    rowsById.set(seat.rowId, list);
  }
  const rows: MapRow[] = layout.rows
    .map((r) => ({
      id: r.id,
      label: r.label,
      seats: (rowsById.get(r.id) ?? []).sort((a, b) => a.indexInRow - b.indexInRow),
    }))
    .filter((r) => r.seats.length > 0);

  // Stack upper floors below the floor beneath them (plan view only).
  const levels = [...new Set(seats.map((seat) => seat.floorLevel))].sort((a, b) => a - b);
  const offsets = new Map<number, number>([[levels[0] ?? 0, 0]]);
  const floorBands: FloorBand[] = [];
  const lowestSeatY = new Map<number, number>();
  for (const seat of layout.seats) {
    const level = floorOf.get(seat.sectionId) ?? 0;
    lowestSeatY.set(level, Math.min(lowestSeatY.get(level) ?? Infinity, seat.position.y));
  }
  for (let i = 1; i < levels.length; i++) {
    const below = seats.filter((seat) => seat.floorLevel === levels[i - 1]);
    const here = seats.filter((seat) => seat.floorLevel === levels[i]);
    const belowEnd = Math.max(...below.map((seat) => seat.planZ)) + 0.6;
    const offset = belowEnd + FLOOR_GAP_M - (Math.min(...here.map((seat) => seat.z)) - 0.6);
    offsets.set(levels[i]!, offset);
    for (const seat of here) seat.planZ = seat.z + offset;
    const names = layout.sections
      .filter((sec) => sec.floorLevel === levels[i])
      .map((sec) => sec.name);
    floorBands.push({
      floorLevel: levels[i]!,
      label: names.join(', '),
      planZ: belowEnd + FLOOR_GAP_M / 2,
    });
  }

  // Elements belong to the highest floor whose seats start at or below their base.
  const elements: PlanElement[] = layout.elements.map((element) => {
    let level = levels[0] ?? 0;
    for (const candidate of levels) {
      if ((lowestSeatY.get(candidate) ?? Infinity) <= element.box.y + 0.5) level = candidate;
    }
    return {
      type: element.type,
      x: element.box.x,
      planZ: element.box.z + (offsets.get(level) ?? 0),
      w: element.box.w,
      d: element.box.d,
    };
  });

  const priceClasses = priceClassBands(rows, priceByCategory, options.priceClassGapM ?? 0, {
    elements,
    floorBands,
  });

  const halfScreen = layout.screen.widthM / 2;
  const xs = seats.flatMap((seat) => [seat.x - seat.widthM / 2, seat.x + seat.widthM / 2]);
  const zs = [...seats.map((seat) => seat.planZ), ...elements.map((e) => e.planZ + e.d / 2)];
  if ((options.priceClassGapM ?? 0) > 0) {
    zs.push(...priceClasses.map((band) => band.headingZ + 0.2));
  }
  return {
    seats,
    elements,
    floorBands,
    priceClasses,
    byId: new Map(seats.map((seat) => [seat.id, seat])),
    rows,
    bounds: {
      minX: Math.min(-halfScreen, ...xs),
      maxX: Math.max(halfScreen, ...xs),
      minZ: 0,
      maxZ: Math.max(...zs) + 0.6,
    },
    screenWidthM: layout.screen.widthM,
    screenCurvatureRadiusM: layout.screen.curvatureRadiusM,
  };
}

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/**
 * Groups rows into price-class bands and, when `gapM` > 0, pushes each band back by `gapM`
 * per band in front of it (seats, plan elements and floor labels alike), leaving room for a
 * heading behind every band. Mutates `planZ` of the seats and the given extras.
 */
function priceClassBands(
  rows: MapRow[],
  priceByCategory: Map<string, Money>,
  gapM: number,
  extras: { elements: PlanElement[]; floorBands: FloorBand[] },
): PriceClassBand[] {
  const ordered = rows
    .map((row) => ({ row, z: average(row.seats.map((seat) => seat.planZ)) }))
    .sort((a, b) => a.z - b.z);

  const dominant = (row: MapRow) => {
    const counts = new Map<string, number>();
    for (const seat of row.seats)
      counts.set(seat.categoryId, (counts.get(seat.categoryId) ?? 0) + 1);
    return [...counts.entries()].sort(
      ([a, countA], [b, countB]) =>
        countB - countA ||
        (priceByCategory.get(b)?.amountMinor ?? 0) - (priceByCategory.get(a)?.amountMinor ?? 0) ||
        a.localeCompare(b),
    )[0]![0];
  };

  const groups: { rows: MapRow[]; key: string; floorLevel: number }[] = [];
  for (const { row } of ordered) {
    const key = dominant(row);
    const floorLevel = row.seats[0]!.floorLevel;
    const last = groups[groups.length - 1];
    if (last && last.key === key && last.floorLevel === floorLevel) last.rows.push(row);
    else groups.push({ rows: [row], key, floorLevel });
  }

  // Boundaries between bands, in plan z before any shift.
  const extent = (group: (typeof groups)[number]) => {
    const zs = group.rows.flatMap((row) => row.seats.map((seat) => seat.planZ));
    return { front: Math.min(...zs), back: Math.max(...zs) };
  };
  const extents = groups.map(extent);
  const boundaries = extents.slice(1).map((e, i) => (extents[i]!.back + e.front) / 2);
  const shiftAt = (z: number) => gapM * boundaries.filter((b) => b < z).length;

  if (gapM > 0) {
    for (const element of extras.elements) element.planZ += shiftAt(element.planZ);
    // A floor label sits just in front of its floor's first band: it moves with that band.
    for (const band of extras.floorBands) {
      const first = groups.findIndex((group) => group.floorLevel === band.floorLevel);
      band.planZ += gapM * Math.max(0, first);
    }
    groups.forEach((group, i) => {
      for (const row of group.rows) for (const seat of row.seats) seat.planZ += gapM * i;
    });
  }

  return groups.map((group, i) => {
    const seats = group.rows.flatMap((row) => row.seats);
    const classes = new Map<string, PriceClass>();
    for (const seat of seats) {
      const entry = classes.get(seat.categoryId) ?? {
        categoryId: seat.categoryId,
        name: seat.categoryName,
        colorHex: seat.colorHex,
        price: seat.price,
        seats: 0,
      };
      entry.seats += 1;
      classes.set(seat.categoryId, entry);
    }
    const back = extents[i]!.back + (gapM > 0 ? gapM * i : 0);
    return {
      classes: [...classes.values()].sort(
        (a, b) =>
          Number(b.categoryId === group.key) - Number(a.categoryId === group.key) ||
          b.seats - a.seats,
      ),
      rowIds: group.rows.map((row) => row.id),
      floorLevel: group.floorLevel,
      minX: Math.min(...seats.map((seat) => seat.x - seat.widthM / 2)),
      maxX: Math.max(...seats.map((seat) => seat.x + seat.widthM / 2)),
      headingZ: back + 0.45 + gapM / 2,
    };
  });
}

/** Screen-reader description of a seat, e.g. "Row B, seat 7, Premium, ₹350.00, available". */
export function describeSeat(
  seat: MapSeat,
  selected: boolean,
  formatPrice: (m: Money) => string,
): string {
  const status = selected
    ? 'selected'
    : seat.state === 'A'
      ? 'available'
      : seat.state === 'M'
        ? 'reserved for you'
        : seat.state === 'H'
          ? 'being booked by someone else'
          : seat.state === 'B'
            ? 'booked'
            : 'not available';
  const parts = [`Row ${seat.rowLabel}, seat ${seat.number}`, seat.categoryName];
  if (seat.type === 'WHEELCHAIR_SPACE') parts.push('wheelchair space');
  if (seat.price && (seat.state === 'A' || selected)) parts.push(formatPrice(seat.price));
  parts.push(status);
  return parts.filter(Boolean).join(', ');
}
