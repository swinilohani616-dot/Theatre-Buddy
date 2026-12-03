import type { Layout, LayoutSeat } from '@theatre-buddy/contracts';
import { useMemo } from 'react';
import { buildSightlineDiagram, type SideElevation, type TopPlan } from './sightline';

const MARGIN = 1;

/**
 * The view without WebGL (docs/05 §10): a side elevation and a plan, both drawn to scale
 * in metres, showing the lines of sight from the seat to the picture.
 */
export function SightlineDiagram({ layout, seat }: { layout: Layout; seat: LayoutSeat }) {
  const diagram = useMemo(() => buildSightlineDiagram(layout, seat), [layout, seat]);
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <figure className="rounded-md bg-house-950 p-3">
        <SideView side={diagram.side} label={seat.label} />
        <figcaption className="mt-2 text-sm text-projector-muted">
          From the side: your eyes, the people in front of you, and the lines to the top and bottom
          of the picture.
        </figcaption>
      </figure>
      <figure className="rounded-md bg-house-950 p-3">
        <TopView top={diagram.top} label={seat.label} />
        <figcaption className="mt-2 text-sm text-projector-muted">
          From above: the shaded wedge is how much of your view the screen fills.
        </figcaption>
      </figure>
    </div>
  );
}

function SideView({ side, label }: { side: SideElevation; label: string }) {
  // SVG y grows downwards; hall y grows upwards, so draw at (z, height − y).
  const flip = (y: number) => side.height - y;
  return (
    <svg
      viewBox={`${-MARGIN} ${-MARGIN} ${side.depth + 2 * MARGIN} ${side.height + 2 * MARGIN}`}
      className="block h-auto w-full"
      role="img"
      aria-label={`Side view of the hall with the lines of sight from ${label} to the screen`}
    >
      <rect
        x={0}
        y={0}
        width={side.depth}
        height={side.height}
        fill="none"
        stroke="var(--color-house-600)"
        strokeWidth={0.06}
      />
      {side.steps.map((step, i) => (
        <rect
          key={i}
          x={Math.min(step.front, step.back)}
          y={flip(step.top)}
          width={Math.abs(step.back - step.front)}
          height={step.top - step.bottom}
          fill="var(--color-house-800)"
        />
      ))}
      {side.elements.map((element, i) => (
        <rect
          key={i}
          x={element.z - element.d / 2}
          y={flip(element.y + element.h)}
          width={element.d}
          height={element.h}
          fill="var(--color-house-500)"
        />
      ))}
      <line
        x1={side.screen.z}
        y1={flip(side.screen.bottom)}
        x2={side.screen.z}
        y2={flip(side.screen.top)}
        stroke="var(--color-projector)"
        strokeWidth={0.25}
      />
      {[side.screen.top, side.screen.bottom].map((y) => (
        <line
          key={y}
          x1={side.eye.z}
          y1={flip(side.eye.y)}
          x2={side.screen.z}
          y2={flip(y)}
          stroke="var(--color-aisle)"
          strokeWidth={0.05}
          strokeDasharray="0.25 0.15"
        />
      ))}
      {side.heads.map((head, i) => (
        <circle
          key={i}
          cx={head.z}
          cy={flip(head.y)}
          r={head.r * 1.6}
          fill="var(--color-projector-muted)"
        />
      ))}
      <circle cx={side.eye.z} cy={flip(side.eye.y)} r={0.22} fill="var(--color-aisle)" />
      <text
        x={side.screen.z + 0.35}
        y={flip(side.screen.top) - 0.3}
        fontSize={0.6}
        className="fill-projector-muted"
      >
        Screen
      </text>
    </svg>
  );
}

function TopView({ top, label }: { top: TopPlan; label: string }) {
  const half = top.width / 2;
  const points = (list: { x: number; z: number }[]) => list.map((p) => `${p.x},${p.z}`).join(' ');
  return (
    <svg
      viewBox={`${-half - MARGIN} ${-MARGIN} ${top.width + 2 * MARGIN} ${top.depth + 2 * MARGIN}`}
      className="block h-auto w-full"
      role="img"
      aria-label={`Plan of the hall showing how much of the view from ${label} the screen fills`}
    >
      <rect
        x={-half}
        y={0}
        width={top.width}
        height={top.depth}
        fill="none"
        stroke="var(--color-house-600)"
        strokeWidth={0.06}
      />
      <polygon points={points(top.wedge)} fill="var(--color-aisle)" fillOpacity={0.16} />
      {top.elements.map((element, i) => (
        <rect
          key={i}
          x={element.x - element.w / 2}
          y={element.z - element.d / 2}
          width={element.w}
          height={element.d}
          fill="var(--color-house-500)"
        />
      ))}
      {top.seats.map((seat) =>
        seat.viewed ? null : (
          <circle key={seat.id} cx={seat.x} cy={seat.z} r={0.16} fill="var(--color-house-600)" />
        ),
      )}
      <polyline
        points={points(top.screen)}
        fill="none"
        stroke="var(--color-projector)"
        strokeWidth={0.2}
        strokeLinecap="round"
      />
      <circle cx={top.eye.x} cy={top.eye.z} r={0.3} fill="var(--color-aisle)" />
    </svg>
  );
}
