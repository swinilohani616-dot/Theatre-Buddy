import type { Box, ElementSpec, ScreenSpec, SeatType } from '@theatre-buddy/contracts';

/**
 * Hall coordinates (docs/05 §2), in metres: origin on the floor, centred under the
 * screen, on the screen plane. +x = audience's right, +y = up, +z = away from the screen.
 * Identical to Three.js world space, so no conversion is needed for 3D (Phase 5).
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface GeneratedSeat {
  sectionCode: string;
  rowLabel: string;
  /** 1-based seat number shown to customers, counting left to right facing the screen. */
  number: number;
  /** "F7" */
  label: string;
  /** 0-based position in the row, left to right. */
  indexInRow: number;
  /** Block index within the row; an aisle separates segments, so seats in different segments are not adjacent. */
  segment: number;
  category: string;
  seatType: SeatType;
  /** Seat centre on its floor: x, floor elevation y, z. */
  position: Vec3;
  /** Rotation about +y; 0 faces the screen (−z). Positive turns the seat towards −x. */
  rotationYDeg: number;
  widthM: number;
  depthM: number;
  /** Seated eye height above the seat's floor. */
  eyeHeightM: number;
  sellable: boolean;
  floorLevel: number;
}

export interface GeneratedRow {
  sectionCode: string;
  label: string;
  /** Front-to-back order within the whole hall. */
  sortOrder: number;
  floorElevationM: number;
  zM: number;
  curveRadiusM: number | null;
}

export interface GeneratedSection {
  code: string;
  name: string;
  floorLevel: number;
  sortOrder: number;
}

export interface GeneratedLayout {
  hall: { widthM: number; depthM: number; heightM: number };
  screen: ScreenSpec;
  sections: GeneratedSection[];
  rows: GeneratedRow[];
  seats: GeneratedSeat[];
  elements: ElementSpec[];
}

export type { Box };
