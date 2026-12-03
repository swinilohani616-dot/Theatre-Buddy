import type { Layout, LayoutSeat } from '@theatre-buddy/contracts';
import {
  HEAD_ABOVE_EYE_M,
  HEAD_RADIUS_M,
  screenPoint,
  seatEye,
  type Vec3,
} from '@theatre-buddy/venue-geometry';
import { buildRiserSteps } from '../scene/riser-steps';

/**
 * Data for the no-WebGL fallback (docs/05 §10): a side elevation (z across, y up) and a
 * top-down plan (x across, z down) of the same sightlines the metrics measure. All
 * lengths in metres, hall coordinates.
 */

export interface SideElevation {
  depth: number;
  height: number;
  steps: { front: number; back: number; bottom: number; top: number }[];
  screen: { z: number; bottom: number; top: number };
  eye: { z: number; y: number };
  /** Heads of the people directly in front, the ones that can block the lower picture. */
  heads: { z: number; y: number; r: number }[];
  elements: { z: number; d: number; y: number; h: number }[];
}

export interface TopPlan {
  width: number;
  depth: number;
  screen: { x: number; z: number }[];
  seats: { id: string; x: number; z: number; viewed: boolean }[];
  eye: { x: number; z: number };
  /** The wedge of the floor plan the picture fills, from the eye to the screen's edges. */
  wedge: { x: number; z: number }[];
  elements: { x: number; z: number; w: number; d: number }[];
}

export interface SightlineDiagram {
  side: SideElevation;
  top: TopPlan;
}

/** Profile sample closest to x. */
function nearest<T extends { x: number }>(items: T[], x: number): T | undefined {
  return items.reduce<T | undefined>(
    (best, item) => (!best || Math.abs(item.x - x) < Math.abs(best.x - x) ? item : best),
    undefined,
  );
}

export function buildSightlineDiagram(layout: Layout, seat: LayoutSeat): SightlineDiagram {
  const eye = seatEye(seat);
  const { screen, hall } = layout;
  const floorOf = new Map(layout.sections.map((s) => [s.id, s.floorLevel]));
  const level = floorOf.get(seat.sectionId) ?? 0;

  const steps = buildRiserSteps(layout).map((step) => {
    const sample = nearest(step.profile, eye.x)!;
    return { front: sample.front, back: sample.back, bottom: step.bottomY, top: step.topY };
  });

  // For each row in front on the same floor, the seat nearest in x: its head is the one
  // in the sightline.
  const rowsInFront = layout.rows.filter(
    (r) => (floorOf.get(r.sectionId) ?? 0) === level && r.zM < seat.position.z - 0.2,
  );
  const heads = rowsInFront.flatMap((row) => {
    const candidates = layout.seats
      .filter((s) => s.rowId === row.id)
      .map((s) => ({ x: s.position.x, seat: s }));
    const closest = nearest(candidates, eye.x);
    if (!closest || Math.abs(closest.x - eye.x) > closest.seat.widthM) return [];
    const headEye = seatEye(closest.seat);
    return [{ z: headEye.z, y: headEye.y + HEAD_ABOVE_EYE_M, r: HEAD_RADIUS_M }];
  });

  const outline: Vec3[] = Array.from({ length: 17 }, (_, i) =>
    screenPoint(screen, i / 16 - 0.5, 0),
  );

  return {
    side: {
      depth: hall.depthM,
      height: hall.heightM,
      steps,
      screen: {
        z: screenPoint(screen, 0, 0).z,
        bottom: screen.bottomElevationM,
        top: screen.bottomElevationM + screen.heightM,
      },
      eye: { z: eye.z, y: eye.y },
      heads,
      elements: layout.elements.map(({ box }) => ({ z: box.z, d: box.d, y: box.y, h: box.h })),
    },
    top: {
      width: hall.widthM,
      depth: hall.depthM,
      screen: outline.map((p) => ({ x: p.x, z: p.z })),
      seats: layout.seats.map((s) => ({
        id: s.id,
        x: s.position.x,
        z: s.position.z,
        viewed: s.id === seat.id,
      })),
      eye: { x: eye.x, z: eye.z },
      wedge: [{ x: eye.x, z: eye.z }, ...outline.map((p) => ({ x: p.x, z: p.z }))],
      elements: layout.elements.map(({ box }) => ({ x: box.x, z: box.z, w: box.w, d: box.d })),
    },
  };
}
