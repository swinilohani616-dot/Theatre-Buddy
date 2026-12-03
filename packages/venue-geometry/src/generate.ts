import type { LayoutSpec, SeatType } from '@theatre-buddy/contracts';
import type { GeneratedLayout, GeneratedRow, GeneratedSeat, GeneratedSection } from './types.js';

/** Seated eye height above the seat's floor, by seat type (docs/05 §3.5). */
export const EYE_HEIGHT_M: Record<SeatType, number> = {
  STANDARD: 1.15,
  COMPANION: 1.15,
  RECLINER: 1.0,
  WHEELCHAIR_SPACE: 1.25,
};

/** Front-to-back footprint of a seat, by type. */
export const SEAT_DEPTH_M: Record<SeatType, number> = {
  STANDARD: 0.5,
  COMPANION: 0.5,
  RECLINER: 0.9,
  WHEELCHAIR_SPACE: 1.2,
};

/** A wheelchair space is at least this wide, whatever the section's seat width. */
export const WHEELCHAIR_MIN_WIDTH_M = 0.9;

const round = (value: number) => Math.round(value * 1000) / 1000; // millimetres
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

function seatWidth(type: SeatType, sectionSeatWidth: number): number {
  return type === 'WHEELCHAIR_SPACE'
    ? Math.max(sectionSeatWidth, WHEELCHAIR_MIN_WIDTH_M)
    : sectionSeatWidth;
}

/**
 * Turns an admin's layout spec into seats with coordinates (docs/05 §3).
 *
 * For each row:
 *   z = firstRowDistance + i · rowPitch             (seat centre line)
 *   y = startElevation + i · riser                  (stepped floor / rake)
 * Seats are laid out left to right in blocks separated by aisles and centred on x = 0
 * (plus an optional per-row offset for staggered seating).
 *
 * Curved sections use concentric arcs around a point on the hall axis in front of the
 * first row, (0, firstRowDistance − R). Row i has radius R + i · rowPitch; a seat at
 * arc-length s from the row centre sits at angle θ = s / Rᵢ:
 *   x = Rᵢ · sin θ,  z = z_c + Rᵢ · cos θ,  rotationY = θ   (turned towards the screen)
 *
 * Pure and deterministic: the same spec always yields the same seats.
 */
export function generateLayout(spec: LayoutSpec): GeneratedLayout {
  const sections: GeneratedSection[] = [];
  const rows: GeneratedRow[] = [];
  const seats: GeneratedSeat[] = [];

  spec.sections.forEach((section, sectionIndex) => {
    sections.push({
      code: section.code,
      name: section.name,
      floorLevel: section.floorLevel,
      sortOrder: sectionIndex,
    });
    const curveCentreZ =
      section.curveRadiusM === null ? null : section.firstRowDistanceM - section.curveRadiusM;

    section.rows.forEach((row, rowIndex) => {
      const zRow = section.firstRowDistanceM + rowIndex * section.rowPitchM;
      const yFloor = section.startElevationM + rowIndex * section.riserM;
      const radius =
        section.curveRadiusM === null ? null : section.curveRadiusM + rowIndex * section.rowPitchM;
      rows.push({
        sectionCode: section.code,
        label: row.label,
        sortOrder: rows.length,
        floorElevationM: round(yFloor),
        zM: round(zRow),
        curveRadiusM: radius === null ? null : round(radius),
      });

      // Total row width: seat widths plus one aisle between consecutive blocks.
      const widths = row.blocks.map(
        (block) => block.seats * seatWidth(block.seatType, section.seatWidthM),
      );
      const totalWidth =
        widths.reduce((a, b) => a + b, 0) + (row.blocks.length - 1) * section.aisleWidthM;

      let cursor = -totalWidth / 2 + row.offsetXM; // arc length (or x) of the left edge
      let number = 0;
      row.blocks.forEach((block, blockIndex) => {
        if (blockIndex > 0) cursor += section.aisleWidthM;
        const width = seatWidth(block.seatType, section.seatWidthM);
        for (let i = 0; i < block.seats; i++) {
          number += 1;
          const s = cursor + width / 2;
          cursor += width;

          let x = s;
          let z = zRow;
          let rotation = 0;
          if (radius !== null && curveCentreZ !== null) {
            const theta = s / radius;
            x = radius * Math.sin(theta);
            z = curveCentreZ + radius * Math.cos(theta);
            rotation = toDegrees(theta);
          }

          seats.push({
            sectionCode: section.code,
            rowLabel: row.label,
            number,
            label: `${row.label}${number}`,
            indexInRow: number - 1,
            segment: blockIndex,
            category: block.category,
            seatType: block.seatType,
            position: { x: round(x), y: round(yFloor), z: round(z) },
            rotationYDeg: round(rotation),
            widthM: round(width),
            depthM: SEAT_DEPTH_M[block.seatType],
            eyeHeightM: EYE_HEIGHT_M[block.seatType],
            sellable: !row.unsellableSeats.includes(number),
            floorLevel: section.floorLevel,
          });
        }
      });
    });
  });

  return {
    hall: { ...spec.hall },
    screen: { ...spec.screen },
    sections,
    rows,
    seats,
    elements: spec.elements.map((e) => ({ ...e, box: { ...e.box } })),
  };
}
