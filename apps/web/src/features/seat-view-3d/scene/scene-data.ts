import type { Layout } from '@theatre-buddy/contracts';
import { HEAD_ABOVE_EYE_M, seatEye, type Vec3 } from '@theatre-buddy/venue-geometry';
import { layoutProblem } from '../camera/seatCamera';
import { buildDressing, type Dressing } from './hall-dressing';
import { buildRiserSteps, type RiserStep } from './riser-steps';
import { buildSeatInstances, type SeatInstances } from './seat-instances';

/**
 * Everything the scene draws, derived once per layout (memoised by layout id). Pure: no
 * Three.js here, so it is unit tested and shared with the SVG fallback.
 */

export interface ElementBox {
  type: Layout['elements'][number]['type'];
  /** Box centre in hall coordinates (the payload stores the floor height in y). */
  centre: Vec3;
  size: Vec3;
}

export interface SceneData {
  hall: Layout['hall'];
  screen: Layout['screen'];
  steps: RiserStep[];
  seats: SeatInstances;
  elements: ElementBox[];
  /** Head of a seated person at each drawable seat (the obstruction measure's spheres). */
  heads: { seatId: string; centre: Vec3 }[];
  /** Where a seated person would be in each drawable seat (for the audience silhouettes). */
  people: { seatId: string; floor: Vec3; rotationY: number; eyeHeight: number }[];
  /** Acoustic panels, sconces, step lights and exit signs. */
  dressing: Dressing;
}

export type SceneResult = { ok: true; data: SceneData } | { ok: false; reason: string };

export function elementBoxes(layout: Pick<Layout, 'elements'>): ElementBox[] {
  return layout.elements
    .filter(({ box }) => [box.x, box.y, box.z, box.w, box.h, box.d].every(Number.isFinite))
    .map(({ type, box }) => ({
      type,
      centre: { x: box.x, y: box.y + box.h / 2, z: box.z },
      size: { x: box.w, y: box.h, z: box.d },
    }));
}

export function buildSceneData(layout: Layout): SceneResult {
  const problem = layoutProblem(layout);
  if (problem) return { ok: false, reason: problem };
  const seats = buildSeatInstances(layout);
  if (seats.groups.length === 0) {
    return { ok: false, reason: "None of this hall's seats has a usable position." };
  }
  const drawable = layout.seats.filter((s) => seats.index.has(s.id));
  const steps = buildRiserSteps({ ...layout, seats: drawable });
  return {
    ok: true,
    data: {
      hall: layout.hall,
      screen: layout.screen,
      steps,
      seats,
      elements: elementBoxes(layout),
      heads: drawable.map((seat) => {
        const eye = seatEye(seat);
        return { seatId: seat.id, centre: { ...eye, y: eye.y + HEAD_ABOVE_EYE_M } };
      }),
      people: drawable.map((seat) => ({
        seatId: seat.id,
        floor: { ...seat.position },
        rotationY: (seat.rotationYDeg * Math.PI) / 180,
        eyeHeight: seat.eyeHeightM,
      })),
      dressing: buildDressing({ ...layout, seats: drawable }, steps),
    },
  };
}
