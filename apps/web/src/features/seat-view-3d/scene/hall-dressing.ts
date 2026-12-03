import type { Layout } from '@theatre-buddy/contracts';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import type { RiserStep } from './riser-steps';

/**
 * Where the room's dressing goes, derived from the layout (pure, unit tested): acoustic
 * panels in a steady rhythm along the side and back walls, wall sconces between them,
 * step lights in every aisle (the gaps between seat blocks and beside the walls), and
 * exit signs. The scene merges each kind into one geometry or instanced mesh.
 */

/** A rectangle on a wall. Rotation about +y turns the default +z normal into the room. */
export interface WallQuad {
  centre: Vec3;
  width: number;
  height: number;
  rotationY: number;
  /** Alternating panel shade, 0 or 1. */
  tone: number;
}

export interface Fixture {
  position: Vec3;
  rotationY: number;
  /** Step lights: height of the tread the light shines on. */
  floorY?: number;
}

export interface Dressing {
  panels: WallQuad[];
  sconces: Fixture[];
  stepLights: Fixture[];
  exits: Fixture[];
}

const PANEL_MODULE_M = 1.4;
const PANEL_GAP_M = 0.12;
const WAINSCOT_M = 1.1;
const SCONCE_EVERY = 3;
/** An aisle is a gap of at least this much between seat edges. */
export const MIN_AISLE_M = 0.6;
const WALL_INSET_M = 0.02;

type Row = Layout['rows'][number];

/** Floor height of the stalls (floor level 0) at depth z: the row whose step covers z. */
export function stallsFloorAt(
  layout: Pick<Layout, 'rows' | 'sections'>,
): (z: number) => number {
  const ground = new Set(layout.sections.filter((s) => s.floorLevel === 0).map((s) => s.id));
  const rows = layout.rows
    .filter((r) => ground.has(r.sectionId) && Number.isFinite(r.zM))
    .sort((a, b) => a.zM - b.zM);
  return (z) => {
    let y = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const previous = rows[i - 1];
      const front = previous ? (previous.zM + row.zM) / 2 : row.zM - 0.5;
      if (z >= front) y = row.floorElevationM;
    }
    return y;
  };
}

function wallPanels(
  hall: Layout['hall'],
  floorAt: (z: number) => number,
): { panels: WallQuad[]; sconces: Fixture[] } {
  const panels: WallQuad[] = [];
  const sconces: Fixture[] = [];
  const top = hall.heightM - 0.8;
  const half = hall.widthM / 2 - WALL_INSET_M;
  const count = Math.floor((hall.depthM - 1.5) / PANEL_MODULE_M);
  for (let i = 0; i < count; i++) {
    const z = 1.2 + (i + 0.5) * PANEL_MODULE_M;
    const bottom = floorAt(z) + WAINSCOT_M;
    if (top - bottom < 1) continue;
    for (const side of [-1, 1]) {
      panels.push({
        centre: { x: side * half, y: (top + bottom) / 2, z },
        width: PANEL_MODULE_M - PANEL_GAP_M,
        height: top - bottom,
        rotationY: (-side * Math.PI) / 2,
        tone: i % 2,
      });
      // Sconces sit in the gap after every few panels, at about head height plus a metre.
      if (i % SCONCE_EVERY === 1 && z > 3 && z < hall.depthM - 1) {
        const y = Math.min(hall.heightM - 1.2, floorAt(z) + 2.3);
        sconces.push({
          position: { x: side * (half - 0.01), y, z: z + PANEL_MODULE_M / 2 },
          rotationY: (-side * Math.PI) / 2,
        });
      }
    }
  }
  const backBottom = floorAt(hall.depthM) + WAINSCOT_M;
  const backCount = Math.floor((hall.widthM - 1) / PANEL_MODULE_M);
  if (top - backBottom >= 1) {
    for (let i = 0; i < backCount; i++) {
      panels.push({
        centre: {
          x: -((backCount * PANEL_MODULE_M) / 2) + (i + 0.5) * PANEL_MODULE_M,
          y: (top + backBottom) / 2,
          z: hall.depthM - WALL_INSET_M,
        },
        width: PANEL_MODULE_M - PANEL_GAP_M,
        height: top - backBottom,
        rotationY: Math.PI,
        tone: i % 2,
      });
    }
  }
  return { panels, sconces };
}

/** Front edge (z) of a step at x, from its profile; null outside it. */
function stepFrontAt(step: RiserStep, x: number): number | null {
  const { profile } = step;
  for (let k = 0; k < profile.length - 1; k++) {
    const p = profile[k]!;
    const q = profile[k + 1]!;
    if (x >= p.x && x <= q.x) {
      const t = q.x === p.x ? 0 : (x - p.x) / (q.x - p.x);
      return p.front + (q.front - p.front) * t;
    }
  }
  return null;
}

/** Aisle centres (x) in one row: gaps between seat blocks and wide gaps beside the walls. */
export function rowAisles(
  seats: Pick<Layout['seats'][number], 'position' | 'widthM'>[],
  hallWidthM: number,
): number[] {
  const sorted = seats
    .filter((s) => Number.isFinite(s.position.x) && Number.isFinite(s.widthM))
    .sort((a, b) => a.position.x - b.position.x);
  if (sorted.length === 0) return [];
  const aisles: number[] = [];
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const leftEdge = first.position.x - first.widthM / 2;
  const rightEdge = last.position.x + last.widthM / 2;
  const wall = hallWidthM / 2;
  if (leftEdge - -wall >= MIN_AISLE_M + 0.2) aisles.push(leftEdge - Math.min(0.6, (leftEdge + wall) / 2));
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    const from = a.position.x + a.widthM / 2;
    const to = b.position.x - b.widthM / 2;
    if (to - from >= MIN_AISLE_M) aisles.push((from + to) / 2);
  }
  if (wall - rightEdge >= MIN_AISLE_M + 0.2) aisles.push(rightEdge + Math.min(0.6, (wall - rightEdge) / 2));
  return aisles;
}

function stepLights(
  layout: Pick<Layout, 'hall' | 'rows' | 'seats'>,
  steps: RiserStep[],
): Fixture[] {
  const stepByRow = new Map(steps.map((s) => [s.rowId, s]));
  const seatsByRow = new Map<string, Layout['seats']>();
  for (const seat of layout.seats) {
    const list = seatsByRow.get(seat.rowId) ?? [];
    list.push(seat);
    seatsByRow.set(seat.rowId, list);
  }
  const lights: Fixture[] = [];
  for (const row of layout.rows as Row[]) {
    const seats = seatsByRow.get(row.id) ?? [];
    const step = stepByRow.get(row.id);
    for (const x of rowAisles(seats, layout.hall.widthM)) {
      if (step) {
        const front = stepFrontAt(step, x);
        if (front === null) continue;
        // On the riser face, just under the nosing, facing the screen; it lights the tread
        // in front: the next lower step on the same floor, or the floor itself.
        const below = steps
          .filter((s) => s.floorLevel === step.floorLevel && s.topY < step.topY - 0.01)
          .reduce((y, s) => Math.max(y, s.topY), step.floorLevel === 0 ? 0 : step.bottomY);
        lights.push({
          position: { x, y: step.topY - 0.07, z: front + 0.006 },
          rotationY: 0,
          floorY: below,
        });
      } else if (seats.length > 0) {
        const nearest = seats.reduce((a, b) =>
          Math.abs(b.position.x - x) < Math.abs(a.position.x - x) ? b : a,
        );
        lights.push({
          position: { x, y: row.floorElevationM + 0.03, z: nearest.position.z - nearest.depthM },
          rotationY: 0,
          floorY: row.floorElevationM,
        });
      }
    }
  }
  return lights;
}

export function buildDressing(
  layout: Pick<Layout, 'hall' | 'rows' | 'seats' | 'sections'>,
  steps: RiserStep[],
): Dressing {
  const floorAt = stallsFloorAt(layout);
  const { panels, sconces } = wallPanels(layout.hall, floorAt);
  const half = layout.hall.widthM / 2 - WALL_INSET_M - 0.01;
  const exitY = (z: number) => Math.min(layout.hall.heightM - 0.5, floorAt(z) + 2.4);
  const backZ = layout.hall.depthM - 1.2;
  return {
    panels,
    sconces,
    stepLights: stepLights(layout, steps),
    exits: [
      { position: { x: -half, y: exitY(1.2), z: 1.2 }, rotationY: Math.PI / 2 },
      { position: { x: half, y: exitY(1.2), z: 1.2 }, rotationY: -Math.PI / 2 },
      { position: { x: -half, y: exitY(backZ), z: backZ }, rotationY: Math.PI / 2 },
      { position: { x: half, y: exitY(backZ), z: backZ }, rotationY: -Math.PI / 2 },
    ],
  };
}
