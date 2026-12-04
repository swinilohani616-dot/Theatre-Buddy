import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROOM } from './palette';
import type { SeatModelKind } from './seat-instances';

/**
 * Cinema seat models (docs/05 §5), sculpted from bevelled extrusions so they read as
 * upholstered furniture rather than boxes: a curved, reclined backrest band, a puffy seat
 * cushion, a headrest, padded armrests on side standards, a moulded back shell and a
 * brushed-metal cupholder. Each is designed in real metres for a nominal seat and then
 * normalised to the 1 × 1 m footprint the instance transform scales to the seat's own
 * width and depth. Local axes match the seat: it faces −z, so the backrest is at +z.
 *
 * A model has two parts, drawn as two instanced meshes with the same transforms:
 * - `fabric`: the upholstery; its vertex colour (a shade) multiplies the per-instance seat
 *   colour, so the cushions take the seat's state (charcoal, grey, or your blue);
 * - `frame`: armrest covers, standards, back shell and metal trim, in their own colours,
 *   unaffected by the seat state.
 *
 * Detail "high" is roughly 1,800 triangles for a standard seat; "low" (software renderers,
 * weak phones and very large halls) uses fewer bevel segments and drops small parts.
 */

export type SeatDetail = 'high' | 'low';

export interface SeatParts {
  fabric: BufferGeometry;
  frame: BufferGeometry | null;
}

const LEATHER = new Color(ROOM.frame);
const SHELL = new Color(ROOM.frame).multiplyScalar(0.85);
const METAL = new Color(ROOM.metal);

/** Paints every vertex one colour (frame parts) or one grey shade (fabric parts). */
function paint(geometry: BufferGeometry, colour: Color | number): BufferGeometry {
  const c = typeof colour === 'number' ? new Color(colour, colour, colour) : colour;
  const count = geometry.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colours, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  return geometry;
}

/** A rounded rectangle centred on (cx, cy). */
function roundedRect(w: number, h: number, r: number, cx = 0, cy = 0): Shape {
  const radius = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001));
  const x = cx - w / 2;
  const y = cy - h / 2;
  const shape = new Shape();
  shape.moveTo(x + radius, y);
  shape.lineTo(x + w - radius, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + radius);
  shape.lineTo(x + w, y + h - radius);
  shape.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  shape.lineTo(x + radius, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

/**
 * A horizontal cross-section of a curved backrest: a band `thickness` deep whose back
 * follows an arc of radius `radius`, concave towards the sitter (shape +y is forward).
 */
function arcBand(halfWidth: number, thickness: number, radius: number, points: number): Shape {
  const back = (x: number) => radius - Math.sqrt(radius * radius - x * x);
  const shape = new Shape();
  for (let i = 0; i <= points; i++) {
    const x = -halfWidth + (2 * halfWidth * i) / points;
    if (i === 0) shape.moveTo(x, back(x));
    else shape.lineTo(x, back(x));
  }
  for (let i = points; i >= 0; i--) {
    const x = -halfWidth + (2 * halfWidth * i) / points;
    shape.lineTo(x, back(x) + thickness);
  }
  shape.closePath();
  return shape;
}

interface Bevel {
  size: number;
  segments: number;
  curve?: number;
}

/**
 * Extrudes a shape (already inset by the bevel size) to `length` along its local z, so the
 * finished solid spans z ∈ [0, length] with rounded, upholstered edges.
 */
function extrude(shape: Shape, length: number, bevel: Bevel): BufferGeometry {
  const b = Math.min(bevel.size, length / 2 - 0.001);
  const geometry = new ExtrudeGeometry(shape, {
    depth: Math.max(0.001, length - 2 * b),
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: bevel.segments,
    curveSegments: bevel.curve ?? 4,
    steps: 1,
  });
  geometry.translate(0, 0, b);
  return geometry;
}

/**
 * A plan-view part (cushions, plinths): the shape's x is the seat's x, its y points forward
 * (−z), and the solid rises from `bottom` by `height`.
 */
function plan(shape: Shape, bottom: number, height: number, bevel: Bevel): BufferGeometry {
  // rotateX(−90°) maps (x, y, z) → (x, z, −y): the extrusion becomes height, shape y → −z.
  return extrude(shape, height, bevel)
    .rotateX(-Math.PI / 2)
    .translate(0, bottom, 0);
}

/**
 * A side-profile part (standards, armrests): the shape's x points forward (−z) and its y is
 * height; the solid is `width` thick, centred on x = `atX`.
 */
function profile(shape: Shape, width: number, atX: number, bevel: Bevel): BufferGeometry {
  // rotateY(90°) maps (x, y, z) → (z, y, −x): the extrusion runs along x, shape x → −z.
  return extrude(shape, width, bevel)
    .rotateY(Math.PI / 2)
    .translate(atX - width / 2, 0, 0);
}

/**
 * A curved, reclined back part (backrests, headrests, back shells): an arc band extruded
 * upwards by `height`, tilted back by `tilt` about its bottom edge, then moved to `at`.
 */
function reclined(
  band: Shape,
  height: number,
  tilt: number,
  at: { y: number; z: number },
  bevel: Bevel,
): BufferGeometry {
  return plan(band, 0, height, bevel).rotateX(tilt).translate(0, at.y, at.z);
}

/** Where the top edge of a reclined part ends up, to stack a headrest on a backrest. */
function topOf(height: number, tilt: number, at: { y: number; z: number }) {
  return { y: at.y + height * Math.cos(tilt), z: at.z + height * Math.sin(tilt) };
}

function cupholder(x: number, y: number, z: number): BufferGeometry {
  const ring = new TorusGeometry(0.034, 0.0075, 6, 18).rotateX(Math.PI / 2).translate(x, y, z);
  return paint(ring, METAL);
}

function finish(parts: BufferGeometry[], nominalWidth: number, nominalDepth: number) {
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const merged = mergeGeometries(flat);
  for (const part of new Set([...parts, ...flat])) part.dispose();
  // Smooth shading across the bevels, keeping hard edges where faces meet at a sharp angle.
  const smooth = toCreasedNormals(merged, Math.PI / 3.2);
  if (smooth !== merged) merged.dispose();
  smooth.scale(1 / nominalWidth, 1, 1 / nominalDepth);
  smooth.computeBoundingSphere();
  return smooth;
}

/**
 * A premium high-back cinema seat for a 0.5 m (filled) × 0.5 m footprint: rocker cushion,
 * curved backrest reclined 14°, headrest, padded armrests on side standards.
 */
function standardSeat(detail: SeatDetail): SeatParts {
  const high = detail === 'high';
  const soft: Bevel = { size: 0.035, segments: high ? 3 : 1 };
  const firm: Bevel = { size: 0.012, segments: 1 };
  const arcPoints = high ? 10 : 4;
  const tilt = 0.24;
  const back = { y: 0.46, z: 0.17 };
  const backHeight = 0.62;
  const head = topOf(backHeight + 0.015, tilt, back);

  const fabric = [
    // Seat cushion, its front edge lifted a little.
    paint(
      plan(roundedRect(0.4 - 0.07, 0.46 - 0.07, 0.07, 0, 0.05), 0.35, 0.13, soft).rotateX(0.05),
      1,
    ),
    // Curved backrest.
    paint(
      reclined(arcBand(0.205 - 0.03, 0.1 - 0.06, 0.75, arcPoints), backHeight, tilt, back, soft),
      1,
    ),
    // Headrest, a shade darker like a contrasting panel.
    paint(
      reclined(arcBand(0.15 - 0.03, 0.09 - 0.06, 0.6, arcPoints), 0.16, tilt, head, soft),
      0.82,
    ),
  ];

  const frame: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    // Side standard: from the floor to under the armrest.
    frame.push(
      paint(
        profile(roundedRect(0.54 - 0.024, 0.6 - 0.024, 0.06, 0.03, 0.3), 0.05, side * 0.225, firm),
        SHELL,
      ),
    );
    // Padded armrest cover.
    frame.push(
      paint(
        profile(roundedRect(0.5 - 0.03, 0.065 - 0.03, 0.03, 0.04, 0.655), 0.085, side * 0.225, {
          size: 0.015,
          segments: high ? 2 : 1,
        }),
        LEATHER,
      ),
    );
  }
  // Seat pan under the cushion.
  frame.push(paint(plan(roundedRect(0.38, 0.4, 0.04, 0, 0.04), 0.29, 0.06, firm), SHELL));
  if (high) {
    // Moulded back shell behind the backrest, seen by the row behind.
    frame.push(
      paint(
        reclined(
          arcBand(0.215 - 0.01, 0.03 - 0.02, 0.75, arcPoints),
          backHeight + 0.17,
          tilt,
          {
            y: back.y - 0.02,
            z: back.z + 0.012,
          },
          { size: 0.01, segments: 1 },
        ),
        SHELL,
      ),
    );
    frame.push(cupholder(0.225, 0.69, -0.21));
  }
  return { fabric: finish(fabric, 0.5, 0.5), frame: finish(frame, 0.5, 0.5) };
}

/**
 * A luxury recliner for a 0.85 m (filled) × 0.9 m footprint: deep cushion, reclined curved
 * back with a pillow headrest, wide upholstered arms with leather tops, closed footrest.
 */
function reclinerSeat(detail: SeatDetail): SeatParts {
  const high = detail === 'high';
  const soft: Bevel = { size: 0.05, segments: high ? 3 : 1 };
  const arcPoints = high ? 10 : 4;
  const tilt = 0.32;
  const back = { y: 0.4, z: 0.3 };
  const backHeight = 0.66;
  const head = topOf(backHeight + 0.01, tilt, back);

  const fabric = [
    paint(plan(roundedRect(0.56 - 0.1, 0.62 - 0.1, 0.08, 0, 0.06), 0.26, 0.19, soft), 1),
    paint(
      reclined(arcBand(0.29 - 0.05, 0.17 - 0.1, 1.1, arcPoints), backHeight, tilt, back, soft),
      1,
    ),
    paint(reclined(arcBand(0.22 - 0.05, 0.13 - 0.1, 0.8, arcPoints), 0.2, tilt, head, soft), 0.82),
    // Closed footrest panel under the cushion's front edge.
    paint(
      plan(roundedRect(0.54 - 0.04, 0.08 - 0.04, 0.03, 0, 0.37), 0.1, 0.17, {
        size: 0.02,
        segments: 1,
      }),
      0.78,
    ),
  ];
  for (const side of [-1, 1]) {
    // Wide upholstered arms, a shade darker than the cushions.
    fabric.push(
      paint(
        profile(roundedRect(0.82 - 0.08, 0.5 - 0.08, 0.1, 0.02, 0.37), 0.13, side * 0.355, soft),
        0.7,
      ),
    );
  }

  const frame: BufferGeometry[] = [
    // Plinth on the floor.
    paint(plan(roundedRect(0.78, 0.8, 0.05, 0, 0.02), 0, 0.11, { size: 0.01, segments: 1 }), SHELL),
  ];
  for (const side of [-1, 1]) {
    frame.push(
      paint(
        profile(roundedRect(0.8 - 0.03, 0.05 - 0.02, 0.025, 0.02, 0.645), 0.15, side * 0.355, {
          size: 0.015,
          segments: high ? 2 : 1,
        }),
        LEATHER,
      ),
    );
  }
  if (high) {
    frame.push(
      paint(
        reclined(
          arcBand(0.3 - 0.01, 0.03 - 0.02, 1.1, arcPoints),
          backHeight + 0.2,
          tilt,
          {
            y: back.y - 0.02,
            z: back.z + 0.02,
          },
          { size: 0.01, segments: 1 },
        ),
        SHELL,
      ),
    );
    frame.push(cupholder(0.355, 0.672, -0.3));
  }
  return { fabric: finish(fabric, 0.85, 0.9), frame: finish(frame, 0.85, 0.9) };
}

/**
 * A wheelchair space: an open floor bay, a thin plinth with a marked top (the texture adds
 * the border and the access symbol). Normalised to the bay's own footprint.
 */
function wheelchairBay(): SeatParts {
  const top = new PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2).translate(0, 0.022, 0);
  const plinth = new BoxGeometry(1, 0.02, 1).translate(0, 0.01, 0);
  const parts = [paint(top, 1), paint(plinth, 0.35)].map((p) => (p.index ? p.toNonIndexed() : p));
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return { fabric: merged, frame: null };
}

export function seatParts(kind: SeatModelKind, detail: SeatDetail = 'high'): SeatParts {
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
