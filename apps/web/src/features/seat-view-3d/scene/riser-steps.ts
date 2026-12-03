import type { Layout } from '@theatre-buddy/contracts';

/**
 * Stepped floor (risers) from the layout's rows (docs/05 §3.2). Each row stands on a step
 * at its `floorElevationM`. A step reaches halfway to the row in front and halfway to the
 * row behind, so the steps tile the floor without gaps. Curved rows get curved steps: the
 * row's centre line is the arc its seats sit on. Pure; the scene merges the triangles into
 * one geometry (one draw call for the whole stepped floor).
 */

/** Upper floors (balconies) are slabs this thick instead of solid blocks down to the stalls. */
export const SLAB_THICKNESS_M = 0.3;
/** The last row's step runs to the back wall when the wall is at most this far behind it. */
const BACK_WALL_REACH_M = 3;
const CURVE_SEGMENTS = 16;

export interface RiserStep {
  rowId: string;
  label: string;
  floorLevel: number;
  topY: number;
  bottomY: number;
  /** Cross-sections left to right: where the step starts (front) and ends (back) at each x. */
  profile: { x: number; front: number; back: number }[];
}

interface RowLine {
  rowId: string;
  label: string;
  floorLevel: number;
  elevation: number;
  z: number;
  /** z of the row's centre line at x. */
  centreZ: (x: number) => number;
  minX: number;
  maxX: number;
}

/**
 * A curved row is an arc of radius R around (0, z − R) (docs/05 §3.4); a seat on it at
 * angle θ has x = R·sin θ and rotation θ, so R = x / sin θ. The most-rotated seat gives
 * the best-conditioned estimate.
 */
function rowLine(
  row: Layout['rows'][number],
  seats: Layout['seats'],
  floorLevel: number,
): RowLine | null {
  const usable = seats.filter(
    (s) => Number.isFinite(s.position.x) && Number.isFinite(s.rotationYDeg),
  );
  if (usable.length === 0 || !Number.isFinite(row.zM) || !Number.isFinite(row.floorElevationM))
    return null;
  const xs = usable.map((s) => s.position.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const mostTurned = usable.reduce((a, b) =>
    Math.abs(b.rotationYDeg) > Math.abs(a.rotationYDeg) ? b : a,
  );
  const theta = (mostTurned.rotationYDeg * Math.PI) / 180;
  const radius = Math.abs(theta) > 0.002 ? mostTurned.position.x / Math.sin(theta) : Infinity;
  let centreZ: (x: number) => number = () => row.zM;
  if (Number.isFinite(radius) && radius > 0) {
    // Beyond the seats the arc is continued only a little, then kept straight.
    const limit = Math.min(radius * 0.98, Math.max(Math.abs(minX), Math.abs(maxX)) + 1);
    const centre = row.zM - radius;
    centreZ = (x) => {
      const clamped = Math.min(limit, Math.max(-limit, x));
      return centre + Math.sqrt(radius * radius - clamped * clamped);
    };
  }
  return {
    rowId: row.id,
    label: row.label,
    floorLevel,
    elevation: row.floorElevationM,
    z: row.zM,
    centreZ,
    minX,
    maxX,
  };
}

export function buildRiserSteps(
  layout: Pick<Layout, 'hall' | 'rows' | 'seats' | 'sections'>,
): RiserStep[] {
  const floorOf = new Map(layout.sections.map((s) => [s.id, s.floorLevel]));
  const seatsByRow = new Map<string, Layout['seats']>();
  for (const seat of layout.seats) {
    const list = seatsByRow.get(seat.rowId) ?? [];
    list.push(seat);
    seatsByRow.set(seat.rowId, list);
  }
  const lines = layout.rows
    .map((row) => rowLine(row, seatsByRow.get(row.id) ?? [], floorOf.get(row.sectionId) ?? 0))
    .filter((line): line is RowLine => line !== null);

  const halfWidth = layout.hall.widthM / 2;
  const steps: RiserStep[] = [];
  const levels = [...new Set(lines.map((l) => l.floorLevel))];
  for (const level of levels) {
    const rows = lines.filter((l) => l.floorLevel === level).sort((a, b) => a.z - b.z);
    rows.forEach((row, i) => {
      const previous = rows[i - 1];
      const next = rows[i + 1];
      const pitchAhead = previous ? row.z - previous.z : next ? next.z - row.z : 1;
      const pitchBehind = next ? next.z - row.z : pitchAhead;
      const reachesWall = !next && layout.hall.depthM - row.z <= BACK_WALL_REACH_M;

      // The stalls span wall to wall; upper floors only as wide as their seats plus a margin.
      const x0 = level === 0 ? -halfWidth : Math.max(-halfWidth, row.minX - 1);
      const x1 = level === 0 ? halfWidth : Math.min(halfWidth, row.maxX + 1);
      const curved = row.centreZ(x0) !== row.z || row.centreZ(x1) !== row.z;
      const segments = curved ? CURVE_SEGMENTS : 1;

      const profile = Array.from({ length: segments + 1 }, (_, k) => {
        const x = x0 + ((x1 - x0) * k) / segments;
        const centre = row.centreZ(x);
        const front = previous ? (previous.centreZ(x) + centre) / 2 : centre - pitchAhead / 2;
        const back = reachesWall
          ? layout.hall.depthM
          : next
            ? (centre + next.centreZ(x)) / 2
            : centre + pitchBehind / 2;
        return { x, front, back };
      });

      const topY = row.elevation;
      const bottomY = level === 0 ? 0 : Math.max(0, topY - SLAB_THICKNESS_M);
      if (topY - bottomY < 0.005) return; // a row on the flat floor needs no step
      steps.push({ rowId: row.rowId, label: row.label, floorLevel: level, topY, bottomY, profile });
    });
  }
  return steps;
}

type Point = [number, number, number];

/**
 * Triangles (x, y, z per vertex, counter-clockwise seen from outside) for all steps:
 * top, front and back faces, end caps, and an underside for upper-floor slabs.
 */
export function riserTriangles(steps: RiserStep[]): Float32Array {
  const out: number[] = [];
  // a, b, c, d counter-clockwise as seen from outside the solid.
  const quad = (a: Point, b: Point, c: Point, d: Point) =>
    out.push(...a, ...b, ...c, ...a, ...c, ...d);

  for (const step of steps) {
    const { topY: top, bottomY: bottom, profile } = step;
    for (let k = 0; k < profile.length - 1; k++) {
      const p = profile[k]!;
      const q = profile[k + 1]!;
      quad([p.x, top, p.front], [p.x, top, p.back], [q.x, top, q.back], [q.x, top, q.front]);
      quad(
        [p.x, top, p.front],
        [q.x, top, q.front],
        [q.x, bottom, q.front],
        [p.x, bottom, p.front],
      );
      quad([p.x, bottom, p.back], [q.x, bottom, q.back], [q.x, top, q.back], [p.x, top, p.back]);
      if (step.floorLevel > 0) {
        quad(
          [p.x, bottom, p.front],
          [q.x, bottom, q.front],
          [q.x, bottom, q.back],
          [p.x, bottom, p.back],
        );
      }
    }
    const first = profile[0]!;
    const last = profile[profile.length - 1]!;
    quad(
      [first.x, bottom, first.front],
      [first.x, bottom, first.back],
      [first.x, top, first.back],
      [first.x, top, first.front],
    );
    quad(
      [last.x, top, last.front],
      [last.x, top, last.back],
      [last.x, bottom, last.back],
      [last.x, bottom, last.front],
    );
  }
  return new Float32Array(out);
}
