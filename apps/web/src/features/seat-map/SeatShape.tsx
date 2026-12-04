import { memo, type KeyboardEvent } from 'react';
import { SEAT_PATH } from '../../design-system/SeatGlyph';
import { WheelchairMark } from '../../design-system/WheelchairIcon';
import type { MapSeat } from './model';
import { stageOutline } from './stage-colours';

/** The seat glyph occupies this share of the seat's width, leaving a gap between neighbours. */
const GLYPH_FILL = 0.86;

interface SeatShapeProps {
  seat: MapSeat;
  selected: boolean;
  focused: boolean;
  /** Part of the group suggestion being previewed. */
  highlighted: boolean;
  tabbable: boolean;
  showNumber: boolean;
  label: string;
  /** Activatable in every state (admin seat monitor). */
  inspectable?: boolean;
  onActivate: (seat: MapSeat) => void;
  onKeyDown: (seat: MapSeat, event: KeyboardEvent<SVGGElement>) => void;
  onHover: (seat: MapSeat | null) => void;
  registerRef: (id: string, element: SVGGElement | null) => void;
}

/**
 * One seat on the stage, drawn at its real position and rotation (metres) with the screen at
 * the bottom of the plan (y = −planZ). State is shown by shape as well as colour (docs/11 §4),
 * so the map works without colour vision:
 *   available: outline in the category colour · selected: seat-blue fill + white check mark
 *   reserved by me: seat-blue fill + white clock badge (the same blue as the 3D view)
 *   held by someone: diagonal hatching · booked: dim solid · not for sale: dim + ×
 */
export const SeatShape = memo(function SeatShape({
  seat,
  selected,
  focused,
  highlighted,
  tabbable,
  showNumber,
  label,
  inspectable = false,
  onActivate,
  onKeyDown,
  onHover,
  registerRef,
}: SeatShapeProps) {
  const size = seat.widthM * GLYPH_FILL;
  const scale = size / 24;
  const interactive = inspectable || seat.state === 'A' || selected;

  const outline = stageOutline(seat.colorHex);
  let fill = 'transparent';
  let stroke = outline;
  const mine = seat.state === 'M';
  if (selected || mine) {
    fill = 'var(--color-seat-blue)';
    stroke = 'var(--color-seat-blue)';
  } else if (seat.state === 'H') {
    fill = 'url(#seat-hatch)';
    stroke = 'var(--color-bone-muted)';
  } else if (seat.state === 'B' || seat.state === 'X') {
    fill = 'var(--color-stage-line)';
    stroke = 'var(--color-stage-line)';
  }

  return (
    <g
      ref={(element) => registerRef(seat.id, element)}
      role="button"
      tabIndex={tabbable ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      aria-disabled={interactive ? undefined : true}
      data-seat={seat.label}
      // The plan is mirrored top-to-bottom (screen at the bottom), so the turn of curved rows
      // flips sign; the glyph itself stays upright.
      transform={`translate(${seat.x} ${-seat.planZ}) rotate(${seat.rotationYDeg}) scale(${scale}) translate(-12 -12)`}
      className={`outline-none ${interactive ? 'cursor-pointer' : 'cursor-not-allowed'}`}
      onClick={() => onActivate(seat)}
      onKeyDown={(event) => onKeyDown(seat, event)}
      onPointerEnter={() => onHover(seat)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(seat)}
    >
      {/* Invisible hit area covering the whole seat cell. */}
      <rect x="-1" y="-1" width="26" height="26" fill="transparent" />
      {highlighted && !selected && (
        <rect
          x="-2"
          y="-2"
          width="28"
          height="28"
          rx="7"
          fill="var(--color-marquee)"
          opacity={0.3}
        />
      )}
      <path
        d={SEAT_PATH}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.8}
        className={
          interactive && !selected ? 'transition-[stroke] duration-[120ms] hover:stroke-bone' : ''
        }
      />
      {selected && (
        <path
          d="M8.5 15.5l2.6 2.6 4.6-5.2"
          fill="none"
          stroke="var(--color-white)"
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      )}
      {mine && !selected && (
        // Reserved for me: a small clock badge (docs/11 §4), the timer is running.
        <g data-mine="true" aria-hidden="true">
          <circle
            cx="12"
            cy="15.5"
            r="4.6"
            fill="none"
            stroke="var(--color-white)"
            strokeWidth={1.6}
          />
          <path
            d="M12 13.2v2.5l1.7 1"
            fill="none"
            stroke="var(--color-white)"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </g>
      )}
      {seat.state === 'X' && !selected && (
        <path
          d="M9 13l6 6M15 13l-6 6"
          stroke="var(--color-bone-muted)"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      )}
      {seat.type === 'WHEELCHAIR_SPACE' && !selected && (
        <WheelchairMark color={outline} transform="translate(7.2 11.2) scale(0.42)" />
      )}
      {showNumber && seat.type !== 'WHEELCHAIR_SPACE' && !selected && seat.state === 'A' && (
        <text
          x="12"
          y="17"
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="7"
          className="fill-bone-muted font-mono"
          aria-hidden="true"
        >
          {seat.number}
        </text>
      )}
      {focused && (
        <rect
          x="0.5"
          y="0.5"
          width="23"
          height="23"
          rx="5"
          fill="none"
          stroke="var(--color-bone)"
          strokeWidth={1.8}
        />
      )}
    </g>
  );
});
