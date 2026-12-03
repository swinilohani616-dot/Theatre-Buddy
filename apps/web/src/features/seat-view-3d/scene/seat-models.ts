import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  CylinderGeometry,
  PlaneGeometry,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SeatModelKind } from './seat-instances';

/**
 * Low-poly seat models (docs/05 §5). Each is designed in real metres for a nominal seat and
 * then normalised to the 1 × 1 m footprint the instance transform scales to the seat's own
 * width and depth. Local axes match the seat: it faces −z, so the backrest is at +z.
 *
 * Parts carry a vertex colour that the per-instance colour multiplies: fabric is white (it
 * takes the seat's category or state colour), armrests and standards are dark plastic, so
 * a seat reads as upholstered whatever its colour. Detail "high" is about 140 triangles for
 * a standard seat and 190 for a recliner; "low" (software renderers, weak phones and very
 * large halls) is plain boxes, about 60.
 */

export type SeatDetail = 'high' | 'low';

const FABRIC = 1;
const TRIM = 0.16;
const BASE = 0.1;

function tint(geometry: BufferGeometry, shade: number): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  const colours = new Float32Array(count * 3).fill(shade);
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  return geometry;
}

function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  shade = FABRIC,
  tiltX = 0,
): BufferGeometry {
  const geometry = new BoxGeometry(w, h, d);
  if (tiltX) geometry.rotateX(tiltX);
  return tint(geometry.translate(x, y, z), shade);
}

/** A rounded edge: a cylinder lying along x. */
function roll(
  length: number,
  radius: number,
  x: number,
  y: number,
  z: number,
  shade = FABRIC,
): BufferGeometry {
  const geometry = new CylinderGeometry(radius, radius, length, 8, 1, false);
  geometry.rotateZ(Math.PI / 2);
  return tint(geometry.translate(x, y, z), shade);
}

function finish(parts: BufferGeometry[], nominalWidth: number, nominalDepth: number) {
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  for (const part of parts) part.dispose();
  merged.scale(1 / nominalWidth, 1, 1 / nominalDepth);
  merged.computeBoundingSphere();
  return merged;
}

/** A standard cinema seat for a 0.5 m (filled) × 0.5 m footprint. */
function standardSeat(detail: SeatDetail): BufferGeometry {
  const parts = [
    // Side standards and armrests (shared with the neighbours in a real row).
    box(0.04, 0.6, 0.5, -0.232, 0.3, 0.02, BASE),
    box(0.04, 0.6, 0.5, 0.232, 0.3, 0.02, BASE),
    box(0.06, 0.05, 0.46, -0.232, 0.625, -0.02, TRIM),
    box(0.06, 0.05, 0.46, 0.232, 0.625, -0.02, TRIM),
    // Seat cushion and backrest, the back leaning 12° back.
    box(0.42, 0.1, 0.42, 0, 0.44, -0.06),
    box(0.44, 0.58, 0.1, 0, 0.78, 0.2, FABRIC, 0.21),
  ];
  if (detail === 'high') {
    parts.push(
      roll(0.42, 0.055, 0, 0.445, -0.27), // front edge of the cushion
      roll(0.44, 0.06, 0, 1.06, 0.26), // rounded top of the backrest
      box(0.36, 0.14, 0.04, 0, 0.56, 0.24, TRIM, 0.21), // back panel shell
    );
  }
  return finish(parts, 0.5, 0.5);
}

/** A recliner for a 0.85 m (filled) × 0.9 m footprint: deep, padded, wide armrests. */
function reclinerSeat(detail: SeatDetail): BufferGeometry {
  const pad = 0.7; // armrests and base read a shade darker than the cushions
  const parts = [
    box(0.8, 0.22, 0.78, 0, 0.11, 0.02, BASE), // plinth
    box(0.56, 0.2, 0.62, 0, 0.36, -0.06), // cushion
    box(0.6, 0.7, 0.24, 0, 0.78, 0.3, FABRIC, 0.26), // backrest
    box(0.13, 0.36, 0.78, -0.355, 0.4, 0.02, pad), // armrests
    box(0.13, 0.36, 0.78, 0.355, 0.4, 0.02, pad),
    box(0.54, 0.24, 0.07, 0, 0.24, -0.38), // footrest panel (closed)
  ];
  if (detail === 'high') {
    parts.push(
      roll(0.56, 0.1, 0, 0.37, -0.36), // cushion front
      roll(0.6, 0.12, 0, 1.12, 0.39), // backrest top
      box(0.4, 0.16, 0.08, 0, 1.0, 0.21, FABRIC, 0.26), // headrest pillow
    );
    // Padded tops of the armrests, running front to back.
    for (const side of [-1, 1]) {
      const arm = new CylinderGeometry(0.065, 0.065, 0.78, 8, 1, false);
      arm.rotateX(Math.PI / 2);
      parts.push(tint(arm.translate(side * 0.355, 0.58, 0.02), pad));
    }
  }
  return finish(parts, 0.85, 0.9);
}

/**
 * A wheelchair space: an open floor bay, a thin plinth with a marked top (the texture adds
 * the border and the access symbol). Normalised to the bay's own footprint.
 */
function wheelchairBay(): BufferGeometry {
  const top = new PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2).translate(0, 0.022, 0);
  const plinth = box(1, 0.02, 1, 0, 0.01, 0, 0.35);
  return finish([tint(top, FABRIC), plinth], 1, 1);
}

export function seatGeometry(kind: SeatModelKind, detail: SeatDetail = 'high'): BufferGeometry {
  switch (kind) {
    case 'standard':
      return standardSeat(detail);
    case 'recliner':
      return reclinerSeat(detail);
    case 'wheelchair':
      return wheelchairBay();
  }
}

/** Nominal eye height the silhouette is built for (a standard seat, docs/05 §3.5). */
export const SILHOUETTE_EYE_M = 1.15;

/**
 * A seated person seen from behind: shoulders, torso and head, about 120 triangles. Built
 * at the seat's local origin for a standard eye height; the instance scales it vertically
 * to the seat's own eye height. The head sits where the obstruction measure puts it.
 */
export function silhouetteGeometry(headSegments: number): BufferGeometry {
  const eye = SILHOUETTE_EYE_M;
  const back = 0.1; // the eye is this far behind the seat centre (EYE_BACK_OFFSET_M)
  const head = new SphereGeometry(0.1, Math.max(6, headSegments), Math.max(4, headSegments - 2));
  head.scale(0.85, 1.15, 0.95).translate(0, eye + 0.08, back);
  const neck = new CylinderGeometry(0.05, 0.055, 0.12, 6).translate(0, eye - 0.06, back + 0.02);
  const shoulders = new CylinderGeometry(0.11, 0.11, 0.42, 8);
  shoulders
    .rotateZ(Math.PI / 2)
    .scale(1, 1, 0.85)
    .translate(0, eye - 0.17, back + 0.04);
  const torso = new BoxGeometry(0.36, 0.46, 0.2).translate(0, eye - 0.45, back + 0.05);
  const parts = [head, neck, shoulders, torso].map((p) => p.toNonIndexed());
  const merged = mergeGeometries(parts);
  for (const part of [head, neck, shoulders, torso, ...parts]) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}
