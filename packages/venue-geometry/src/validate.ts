import type { LayoutSpec } from '@theatre-buddy/contracts';
import type { GeneratedLayout, GeneratedSeat } from './types.js';

export type LayoutIssueCode =
  | 'OUT_OF_BOUNDS'
  | 'TOO_CLOSE_TO_SCREEN'
  | 'OVERLAP'
  | 'ABOVE_CEILING'
  | 'UNKNOWN_UNSELLABLE_SEAT'
  | 'DUPLICATE_LABEL'
  | 'NO_SELLABLE_SEATS';

export interface LayoutIssue {
  code: LayoutIssueCode;
  message: string;
  /** Seat labels involved (at most a few, to keep reports readable). */
  seats: string[];
}

/** Minimum distance between the screen plane and the nearest seat centre. */
export const MIN_SCREEN_DISTANCE_M = 1.5;
/** Head room required between a seated eye and the ceiling. */
export const MIN_HEADROOM_M = 0.3;
/**
 * Footprints may overlap by up to this much. Seats on a curved row are rectangles placed
 * on an arc, so neighbours' front corners meet by about w·d / 2R (≈1 cm on a 12 m arc);
 * real layout mistakes (row pitch too small, rows crossing) overlap by tens of centimetres.
 */
const OVERLAP_TOLERANCE_M = 0.02;

interface Footprint {
  label: string;
  x: number;
  z: number;
  /** Half extents after the tolerance has been taken off. */
  halfW: number;
  halfD: number;
  /** Rotation about y in radians. */
  theta: number;
  floorLevel: number;
  /** Axis-aligned bounds for the broad phase. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function footprint(seat: GeneratedSeat): Footprint {
  const theta = (seat.rotationYDeg * Math.PI) / 180;
  const halfW = Math.max(0, seat.widthM / 2 - OVERLAP_TOLERANCE_M / 2);
  const halfD = Math.max(0, seat.depthM / 2 - OVERLAP_TOLERANCE_M / 2);
  const c = Math.abs(Math.cos(theta));
  const s = Math.abs(Math.sin(theta));
  const extentX = halfW * c + halfD * s;
  const extentZ = halfW * s + halfD * c;
  return {
    label: seat.label,
    x: seat.position.x,
    z: seat.position.z,
    halfW,
    halfD,
    theta,
    floorLevel: seat.floorLevel,
    minX: seat.position.x - extentX,
    maxX: seat.position.x + extentX,
    minZ: seat.position.z - extentZ,
    maxZ: seat.position.z + extentZ,
  };
}

/** Local axes of a seat in the x/z plane: rotating about +y by θ maps x̂ → (cos θ, −sin θ) and ẑ → (sin θ, cos θ). */
function axes(f: Footprint): [number, number][] {
  return [
    [Math.cos(f.theta), -Math.sin(f.theta)],
    [Math.sin(f.theta), Math.cos(f.theta)],
  ];
}

/** Separating axis test for two rotated rectangles: they overlap unless some axis separates them. */
function rectanglesOverlap(a: Footprint, b: Footprint): boolean {
  const [ax, az] = axes(a);
  const [bx, bz] = axes(b);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [nx, nz] of [ax!, az!, bx!, bz!]) {
    const radiusA =
      a.halfW * Math.abs(ax![0] * nx + ax![1] * nz) + a.halfD * Math.abs(az![0] * nx + az![1] * nz);
    const radiusB =
      b.halfW * Math.abs(bx![0] * nx + bx![1] * nz) + b.halfD * Math.abs(bz![0] * nx + bz![1] * nz);
    if (Math.abs(dx * nx + dz * nz) >= radiusA + radiusB) return false;
  }
  return true;
}

/**
 * Finds overlapping seat footprints. Broad phase: sweep-and-prune along x over axis-aligned
 * bounds (sort by left edge, keep an active list), O(n log n + k). Narrow phase: exact test
 * on the rotated rectangles. Seats on different floors (balcony) never collide.
 */
export function findOverlaps(seats: GeneratedSeat[]): [string, string][] {
  const boxes = seats.map(footprint).sort((a, b) => a.minX - b.minX);
  const active: Footprint[] = [];
  const pairs: [string, string][] = [];
  for (const box of boxes) {
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i]!.maxX <= box.minX) active.splice(i, 1);
    }
    for (const other of active) {
      if (
        other.floorLevel === box.floorLevel &&
        other.minZ < box.maxZ &&
        box.minZ < other.maxZ &&
        rectanglesOverlap(other, box)
      ) {
        pairs.push([other.label, box.label]);
      }
    }
    active.push(box);
  }
  return pairs;
}

/**
 * Publish-time checks (docs/05 §3.6). A layout with any issue cannot be published,
 * so no show can ever sell a seat that is physically impossible.
 */
export function validateLayout(layout: GeneratedLayout, spec?: LayoutSpec): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const halfWidth = layout.hall.widthM / 2;
  const first = (list: string[]) => list.slice(0, 5);

  const outOfBounds = layout.seats.filter(
    (s) =>
      Math.abs(s.position.x) + s.widthM / 2 > halfWidth ||
      s.position.z + s.depthM / 2 > layout.hall.depthM ||
      s.position.z < 0,
  );
  if (outOfBounds.length) {
    issues.push({
      code: 'OUT_OF_BOUNDS',
      message: `${outOfBounds.length} seats fall outside the hall walls`,
      seats: first(outOfBounds.map((s) => s.label)),
    });
  }

  const tooClose = layout.seats.filter((s) => s.position.z < MIN_SCREEN_DISTANCE_M);
  if (tooClose.length) {
    issues.push({
      code: 'TOO_CLOSE_TO_SCREEN',
      message: `${tooClose.length} seats are closer than ${MIN_SCREEN_DISTANCE_M} m to the screen`,
      seats: first(tooClose.map((s) => s.label)),
    });
  }

  const ceiling = layout.seats.filter(
    (s) => s.position.y + s.eyeHeightM + MIN_HEADROOM_M > layout.hall.heightM,
  );
  if (ceiling.length) {
    issues.push({
      code: 'ABOVE_CEILING',
      message: `${ceiling.length} seats are too close to the ceiling`,
      seats: first(ceiling.map((s) => s.label)),
    });
  }

  const overlaps = findOverlaps(layout.seats);
  if (overlaps.length) {
    issues.push({
      code: 'OVERLAP',
      message: `${overlaps.length} pairs of seats overlap; increase the row pitch or seat width`,
      seats: first([...new Set(overlaps.flat())]),
    });
  }

  // Seats that stand inside a pillar or wall on the same floor.
  const blocked = layout.seats.filter((s) =>
    layout.elements.some((e) => {
      const b = e.box;
      const onFloor = b.y <= s.position.y + 0.5 && b.y + b.h >= s.position.y;
      return (
        onFloor &&
        Math.abs(s.position.x - b.x) < (b.w + s.widthM) / 2 - OVERLAP_TOLERANCE_M &&
        Math.abs(s.position.z - b.z) < (b.d + s.depthM) / 2 - OVERLAP_TOLERANCE_M
      );
    }),
  );
  if (blocked.length) {
    issues.push({
      code: 'OVERLAP',
      message: `${blocked.length} seats stand inside a pillar, wall or other element`,
      seats: first(blocked.map((s) => s.label)),
    });
  }

  const labels = layout.seats.map((s) => s.label);
  const duplicates = labels.filter((label, i) => labels.indexOf(label) !== i);
  if (duplicates.length) {
    issues.push({
      code: 'DUPLICATE_LABEL',
      message: 'Seat labels must be unique',
      seats: first([...new Set(duplicates)]),
    });
  }

  if (spec) {
    for (const section of spec.sections) {
      for (const row of section.rows) {
        const count = row.blocks.reduce((sum, b) => sum + b.seats, 0);
        const unknown = row.unsellableSeats.filter((n) => n > count);
        if (unknown.length) {
          issues.push({
            code: 'UNKNOWN_UNSELLABLE_SEAT',
            message: `Row ${row.label} has ${count} seats, so seat ${unknown.join(', ')} does not exist`,
            seats: unknown.map((n) => `${row.label}${n}`),
          });
        }
      }
    }
  }

  if (!layout.seats.some((s) => s.sellable)) {
    issues.push({
      code: 'NO_SELLABLE_SEATS',
      message: 'The layout has no seats that can be sold',
      seats: [],
    });
  }

  return issues;
}
