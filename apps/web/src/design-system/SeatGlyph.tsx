/**
 * The seat shape used across Theatre Buddy (docs/11 §4): the familiar front-view
 * seat icon, a narrower backrest above a wider cushion, drawn in a 24×24 box. On
 * curved rows the glyph is rotated so each seat visibly turns toward the screen.
 *
 * Phase 3 adds the state treatments (selected, held, booked…) on top of this shape.
 */
export const SEAT_PATH =
  'M6 5.5a2.5 2.5 0 0 1 2.5-2.5h7A2.5 2.5 0 0 1 18 5.5V13H6z M3.5 13.5A1.5 1.5 0 0 1 5 12h14a1.5 1.5 0 0 1 1.5 1.5V19a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z';

interface SeatGlyphProps {
  x: number;
  y: number;
  size: number;
  /** Rotation in degrees around the seat centre (curved rows). */
  rotation?: number;
  className?: string;
}

/** Renders inside an <svg>. Colours come from the `className` (fill/stroke utilities). */
export function SeatGlyph({ x, y, size, rotation = 0, className = '' }: SeatGlyphProps) {
  const scale = size / 24;
  return (
    <path
      d={SEAT_PATH}
      className={className}
      transform={`translate(${x - size / 2} ${y - size / 2}) rotate(${rotation} ${size / 2} ${size / 2}) scale(${scale})`}
    />
  );
}
