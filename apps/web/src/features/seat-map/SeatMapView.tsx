import { formatMoney } from '@theatre-buddy/contracts';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { describeSeat, type MapSeat, type SeatModel } from './model';
import { SeatShape } from './SeatShape';
import { neighbour } from './selection';
import { ensureVisible, panBy, zoomAt, zoomLevel, type ViewBox } from './viewport';

/** Show seat numbers once the map is zoomed in this far. */
const NUMBERS_FROM_ZOOM = 2.2;
const DRAG_THRESHOLD_PX = 5;

interface SeatMapViewProps {
  model: SeatModel;
  selected: ReadonlySet<string>;
  /** Seats to emphasise, e.g. a group suggestion under the pointer. */
  highlighted: ReadonlySet<string>;
  onToggle: (seat: MapSeat) => void;
  onHover: (seat: MapSeat | null) => void;
  /** Called when the user clicks a seat or moves to it with the keyboard. */
  onFocusSeat?: (seat: MapSeat) => void;
  /** Focus ring and scroll to this seat, e.g. the seat being viewed in 3D. */
  revealSeatId?: string | null;
  /**
   * Every seat can be activated, whatever its state (the admin seat monitor inspects held,
   * booked and blocked seats). Customers can only pick available seats (default).
   */
  inspectAll?: boolean;
}

function fullView(model: SeatModel): ViewBox {
  const { minX, maxX, maxZ } = model.bounds;
  const margin = 1.2;
  return {
    x: minX - margin,
    y: -1.6,
    width: maxX - minX + 2 * margin,
    height: maxZ + 1.6 + margin,
  };
}

const ARROWS: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/**
 * Interactive plan of the hall, drawn to scale: the SVG user unit is one metre, using the
 * hall coordinate system (x across, z away from the screen). Supports zoom (buttons,
 * ctrl/⌘ + wheel, pinch), drag to pan, and full keyboard use (arrow keys + Enter/Space).
 */
export function SeatMapView({
  model,
  selected,
  highlighted,
  onToggle,
  onHover,
  onFocusSeat,
  revealSeatId = null,
  inspectAll = false,
}: SeatMapViewProps) {
  const full = useMemo(() => fullView(model), [model]);
  const [view, setView] = useState<ViewBox>(full);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // Follow a seat chosen elsewhere (the 3D view): adjust state while rendering, not in an effect.
  const [revealed, setRevealed] = useState<string | null>(null);
  if (revealSeatId !== revealed) {
    setRevealed(revealSeatId);
    const seat = revealSeatId ? model.byId.get(revealSeatId) : undefined;
    if (seat) {
      setFocusedId(seat.id);
      setView((current) => ensureVisible(current, full, { x: seat.x, y: seat.planZ }, 1.2));
    }
  }
  const svgRef = useRef<SVGSVGElement>(null);
  const seatRefs = useRef(new Map<string, SVGGElement>());
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ moved: boolean; lastX: number; lastY: number; pinch: number | null }>({
    moved: false,
    lastX: 0,
    lastY: 0,
    pinch: null,
  });

  // The parent keys this component by layout, so a different layout starts a fresh view;
  // refreshed seat states (same layout) keep the user's zoom.

  const zoom = zoomLevel(view, full);
  const tabbableId =
    focusedId ?? model.seats.find((s) => s.state === 'A')?.id ?? model.seats[0]?.id;

  /** Client (CSS pixel) coordinates → map coordinates (metres). */
  const toMap = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      const matrix = svg?.getScreenCTM?.();
      if (!svg || !matrix) return { x: view.x + view.width / 2, y: view.y + view.height / 2 };
      const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
      return { x: point.x, y: point.y };
    },
    [view],
  );

  // Wheel zoom needs a non-passive listener to stop the page scrolling while zooming.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return; // plain wheel scrolls the page
      event.preventDefault();
      const focus = toMap(event.clientX, event.clientY);
      setView((current) => zoomAt(current, full, Math.exp(-event.deltaY * 0.01), focus));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [full, toMap]);

  const registerRef = useCallback((id: string, element: SVGGElement | null) => {
    if (element) seatRefs.current.set(id, element);
    else seatRefs.current.delete(id);
  }, []);

  const activate = useCallback(
    (seat: MapSeat) => {
      if (drag.current.moved) return; // the pointer was dragging the map, not clicking
      setFocusedId(seat.id);
      onFocusSeat?.(seat);
      onToggle(seat);
    },
    [onToggle, onFocusSeat],
  );

  const onSeatKeyDown = useCallback(
    (seat: MapSeat, event: KeyboardEvent<SVGGElement>) => {
      const direction = ARROWS[event.key];
      if (direction) {
        event.preventDefault();
        const next = neighbour(model, seat, direction);
        if (!next) return;
        setFocusedId(next.id);
        onFocusSeat?.(next);
        setView((current) => ensureVisible(current, full, { x: next.x, y: next.planZ }, 1.2));
        seatRefs.current.get(next.id)?.focus();
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onFocusSeat?.(seat);
        onToggle(seat);
      }
    },
    [model, full, onToggle, onFocusSeat],
  );

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    drag.current = { moved: false, lastX: event.clientX, lastY: event.clientY, pinch: null };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      drag.current.pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    }
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const state = drag.current;

    if (pointers.current.size === 2 && state.pinch) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const focus = toMap((a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      setView((current) => zoomAt(current, full, distance / state.pinch!, focus));
      state.pinch = distance;
      state.moved = true;
      return;
    }

    const dxPx = event.clientX - state.lastX;
    const dyPx = event.clientY - state.lastY;
    if (!state.moved && Math.hypot(dxPx, dyPx) < DRAG_THRESHOLD_PX) return;
    if (!state.moved) svgRef.current?.setPointerCapture?.(event.pointerId);
    state.moved = true;
    const from = toMap(state.lastX, state.lastY);
    const to = toMap(event.clientX, event.clientY);
    setView((current) => panBy(current, full, from.x - to.x, from.y - to.y));
    state.lastX = event.clientX;
    state.lastY = event.clientY;
  }

  function onPointerEnd(event: ReactPointerEvent<SVGSVGElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) drag.current.pinch = null;
    // Let the click that follows a drag see `moved`, then reset.
    setTimeout(() => {
      if (pointers.current.size === 0) drag.current.moved = false;
    }, 0);
  }

  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  const screen = screenPath(model);

  return (
    <div className="flex flex-col gap-2">
      <div role="toolbar" aria-label="Map zoom" className="flex justify-end gap-1">
        {[
          {
            label: 'Zoom in',
            text: '+',
            action: () => setView((v) => zoomAt(v, full, 1.5, centre)),
          },
          {
            label: 'Zoom out',
            text: '−',
            action: () => setView((v) => zoomAt(v, full, 1 / 1.5, centre)),
          },
          { label: 'Show the whole hall', text: '⤢', action: () => setView(full) },
        ].map((control) => (
          <button
            key={control.label}
            type="button"
            aria-label={control.label}
            title={control.label}
            onClick={control.action}
            className="flex size-9 items-center justify-center rounded-md border border-house-600 bg-house-800 text-lg text-projector hover:border-projector-muted"
          >
            {control.text}
          </button>
        ))}
      </div>
      <div className="relative overflow-hidden rounded-lg bg-house-900">
        <svg
          ref={svgRef}
          viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
          className="mx-auto block max-h-[70dvh] w-full touch-none select-none"
          style={{ aspectRatio: `${full.width} / ${full.height}` }}
          role="group"
          aria-label={`Seat map, ${model.seats.length} seats. Use arrow keys to move between seats and Enter to select.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <defs>
            <pattern
              id="seat-hatch"
              patternUnits="userSpaceOnUse"
              width="4"
              height="4"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="4" stroke="var(--color-house-500)" strokeWidth="1.6" />
            </pattern>
            {/* Brightest at the screen, fading to nothing at the ellipse edge. */}
            <radialGradient id="seat-map-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--color-projector)" stopOpacity="0.14" />
              <stop offset="100%" stopColor="var(--color-projector)" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* The screen and the light it throws over the first rows. */}
          <clipPath id="seat-map-below-screen">
            <rect x={full.x} y={0} width={full.width} height={full.height} />
          </clipPath>
          <ellipse
            cx={0}
            cy={0}
            rx={model.screenWidthM / 2 + 1.5}
            ry={Math.min(7, model.bounds.maxZ)}
            fill="url(#seat-map-glow)"
            clipPath="url(#seat-map-below-screen)"
            aria-hidden="true"
          />

          {/* Pillars, walls and balcony edges: they explain why some seats score lower. */}
          {model.elements.map((element, i) => (
            <rect
              key={i}
              x={element.x - element.w / 2}
              y={element.planZ - element.d / 2}
              width={element.w}
              height={element.d}
              rx={0.06}
              className="fill-house-600"
              aria-hidden="true"
            />
          ))}
          {model.floorBands.map((band) => (
            <text
              key={band.floorLevel}
              x={0}
              y={band.planZ}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={0.42}
              className="fill-projector-muted"
            >
              {`${band.label} (upstairs)`}
            </text>
          ))}
          <path
            d={screen}
            fill="none"
            stroke="var(--color-projector)"
            strokeWidth={0.14}
            strokeLinecap="round"
            aria-hidden="true"
          />
          <text
            x={0}
            y={-0.55}
            textAnchor="middle"
            fontSize={0.38}
            className="fill-projector-muted"
            aria-hidden="true"
          >
            Screen
          </text>

          {model.rows.map((row) => {
            const first = row.seats[0]!;
            const last = row.seats[row.seats.length - 1]!;
            return (
              <g key={row.id} aria-hidden="true" className="fill-projector-muted" fontSize={0.3}>
                <text
                  x={first.x - first.widthM / 2 - 0.35}
                  y={first.planZ}
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {row.label}
                </text>
                <text
                  x={last.x + last.widthM / 2 + 0.35}
                  y={last.planZ}
                  textAnchor="start"
                  dominantBaseline="middle"
                >
                  {row.label}
                </text>
              </g>
            );
          })}

          {model.seats.map((seat) => {
            const isSelected = selected.has(seat.id);
            return (
              <SeatShape
                key={seat.id}
                seat={seat}
                selected={isSelected}
                focused={seat.id === focusedId}
                highlighted={highlighted.has(seat.id)}
                tabbable={seat.id === tabbableId}
                showNumber={zoom >= NUMBERS_FROM_ZOOM}
                label={describeSeat(seat, isSelected, formatMoney)}
                inspectable={inspectAll}
                onActivate={activate}
                onKeyDown={onSeatKeyDown}
                onHover={onHover}
                registerRef={registerRef}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/** Plan view of the screen: a straight line, or bowed towards the audience when curved. */
function screenPath(model: SeatModel): string {
  const half = model.screenWidthM / 2;
  const radius = model.screenCurvatureRadiusM;
  if (!radius) return `M ${-half} 0 L ${half} 0`;
  const edgeZ = radius * (1 - Math.cos(half / radius));
  // Quadratic through the centre (0, 0): control point at −edgeZ.
  return `M ${-half} ${edgeZ} Q 0 ${-edgeZ} ${half} ${edgeZ}`;
}
