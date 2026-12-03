import { BoxGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SeatModelKind } from './seat-instances';

/**
 * Low-poly seat models on a 1 × 1 m footprint (scaled per instance to the seat's width and
 * depth). Local axes match the seat: it faces −z, so the backrest is at +z. Heights are
 * real metres: a cinema seat cushion is ~0.45 m high and its back ~1.0 m. Each model is a
 * handful of merged boxes, about 36–60 triangles, far under the 800-triangle budget.
 */
function box(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y, z);
}

function merged(parts: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

export function seatGeometry(kind: SeatModelKind): BufferGeometry {
  switch (kind) {
    case 'standard':
      return merged([
        box(0.7, 0.3, 0.5, 0, 0.15, 0), // pedestal
        box(1, 0.14, 0.78, 0, 0.38, -0.06), // cushion
        box(1, 0.62, 0.14, 0, 0.66, 0.36), // backrest, top at 0.97 m
      ]);
    case 'recliner':
      return merged([
        box(0.9, 0.3, 0.6, 0, 0.15, 0.05),
        box(1, 0.18, 0.6, 0, 0.36, 0.02), // wide cushion
        box(0.9, 0.12, 0.3, 0, 0.28, -0.4), // footrest
        box(1, 0.55, 0.16, 0, 0.62, 0.38), // backrest, top at 0.9 m
        box(0.12, 0.16, 0.6, -0.44, 0.5, 0.02), // armrests
        box(0.12, 0.16, 0.6, 0.44, 0.5, 0.02),
      ]);
    case 'wheelchair':
      // An open space: a low marked plinth, so the floor area reads as a place.
      return box(1, 0.04, 0.9, 0, 0.02, 0);
  }
}
