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
import { describeSeat, type MapSeat, type PriceClassBand, type SeatModel } from './model';
import { SeatShape } from './SeatShape';
import { formatShortPrice } from './stage-colours';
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
  /** Draw a price heading ("₹350 Premium") over each price-class band (the seat page). */
  priceHeadings?: boolean;
}

/** Room below the screen line for the "All eyes this way" marker, in metres. */
const BELOW_SCREEN_M = 1.7;

function fullView(model: SeatModel): ViewBox {
  const { minX, maxX, maxZ } = model.bounds;
  const margin = 1.2;
  // A little more room at the top, under the zoom controls.
  const top = 1.8;
  return {
    x: minX - margin,
    y: -(maxZ + top),
    width: maxX - minX + 2 * margin,
    height: maxZ + top + BELOW_SCREEN_M,
  };
}

/**
 * Arrow keys follow the drawing: the screen is at the bottom, so "up" moves away from it
 * (the row behind) and "down" towards it (the row in front).
 */
const ARROWS: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'down',
  ArrowDown: 'up',
};

/** Plan z (metres from the screen) to the drawing's y: the screen sits at the bottom. */
const planY = (z: number) => -z;

/**
 * Interactive plan of the hall on the stage, drawn to scale: the SVG user unit is one metre,
 * x across the hall and the screen at the bottom (booking-site convention; the 3D view and
 * the view metrics use the real geometry). Supports zoom (buttons, ctrl/⌘ + wheel, pinch),
 * drag to pan, and full keyboard use (arrow keys + Enter/Space).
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
  priceHeadings = false,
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
      setView((current) => ensureVisible(current, full, { x: seat.x, y: planY(seat.planZ) }, 1.2));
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
        setView((current) =>
          ensureVisible(current, full, { x: next.x, y: planY(next.planZ) }, 1.2),
        );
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

  const zoomControls = [
    { label: 'Zoom in', text: '+', action: () => setView((v) => zoomAt(v, full, 1.5, centre)) },
    {
      label: 'Zoom out',
      text: '−',
      action: () => setView((v) => zoomAt(v, full, 1 / 1.5, centre)),
    },
    { label: 'Show the whole hall', text: '⤢', action: () => setView(full) },
  ];

  return (
    <div className="focus-on-dark relative overflow-hidden rounded-lg bg-stage ring-1 ring-stage-line">
      <div
        role="toolbar"
        aria-label="Map zoom"
        className="glass absolute top-3 right-3 z-10 flex gap-px overflow-hidden rounded-md border border-stage-line"
      >
        {zoomControls.map((control) => (
          <button
            key={control.label}
            type="button"
            aria-label={control.label}
            title={control.label}
            onClick={control.action}
            className="flex size-11 items-center justify-center font-ui text-lg text-bone-muted transition-colors duration-200 hover:bg-stage-raised hover:text-gold-soft sm:size-9"
          >
            {control.text}
          </button>
        ))}
      </div>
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
            <line x1="0" y1="0" x2="0" y2="4" stroke="var(--color-bone-muted)" strokeWidth="1.6" />
          </pattern>
          {/* The screen's glow: warm projector light, brightest at the screen. */}
          <radialGradient id="seat-map-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--color-gold-soft)" stopOpacity="0.2" />
            <stop offset="60%" stopColor="var(--color-gold)" stopOpacity="0.05" />
            <stop offset="100%" stopColor="var(--color-gold)" stopOpacity="0" />
          </radialGradient>
          {/* The gilded screen edge: fades out at both ends. */}
          <linearGradient id="seat-map-screen" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="var(--color-gold)" stopOpacity="0.15" />
            <stop offset="50%" stopColor="var(--color-gold-soft)" stopOpacity="1" />
            <stop offset="100%" stopColor="var(--color-gold)" stopOpacity="0.15" />
          </linearGradient>
        </defs>

        {/* The screen and the light it throws over the first rows (above it in the drawing). */}
        <clipPath id="seat-map-above-screen">
          <rect x={full.x} y={full.y} width={full.width} height={-full.y} />
        </clipPath>
        <ellipse
          cx={0}
          cy={0}
          rx={model.screenWidthM / 2 + 1.5}
          ry={Math.min(7, model.bounds.maxZ)}
          fill="url(#seat-map-glow)"
          clipPath="url(#seat-map-above-screen)"
          aria-hidden="true"
        />

        {/* Pillars, walls and balcony edges: they explain why some seats score lower. */}
        {model.elements.map((element, i) => (
          <rect
            key={i}
            x={element.x - element.w / 2}
            y={planY(element.planZ) - element.d / 2}
            width={element.w}
            height={element.d}
            rx={0.06}
            className="fill-stage-line"
            aria-hidden="true"
          />
        ))}
        {model.floorBands.map((band) => (
          <text
            key={band.floorLevel}
            x={0}
            y={planY(band.planZ)}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={0.42}
            className="fill-bone-muted"
          >
            {`${band.label} (upstairs)`}
          </text>
        ))}
        {priceHeadings &&
          model.priceClasses.map((band) => <PriceHeading key={band.rowIds[0]} band={band} />)}
        <path
          d={screen}
          fill="none"
          stroke="url(#seat-map-screen)"
          strokeWidth={0.14}
          strokeLinecap="round"
          aria-hidden="true"
        />
        <text
          x={0}
          y={0.75}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={0.36}
          letterSpacing={0.06}
          className="fill-gold font-ui"
        >
          All eyes this way
        </text>

        {model.rows.map((row) => {
          const first = row.seats[0]!;
          const last = row.seats[row.seats.length - 1]!;
          return (
            <g key={row.id} aria-hidden="true" className="fill-bone-muted font-ui" fontSize={0.3}>
              <text
                x={first.x - first.widthM / 2 - 0.35}
                y={planY(first.planZ)}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {row.label}
              </text>
              <text
                x={last.x + last.widthM / 2 + 0.35}
                y={planY(last.planZ)}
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
  );
}

/**
 * "₹350 Premium" over a price-class band, left-aligned with its seats, with a hairline
 * underneath. Decorative for screen readers: every seat's label already says its category
 * and price.
 */
function PriceHeading({ band }: { band: PriceClassBand }) {
  const y = planY(band.headingZ);
  const text = band.classes
    .map((c) => (c.price ? `${formatShortPrice(c.price)} ${c.name}` : c.name))
    .join(' · ');
  return (
    <g aria-hidden="true" data-price-heading={text}>
      <text
        x={band.minX}
        y={y - 0.08}
        fontSize={0.34}
        fontWeight={500}
        letterSpacing={0.02}
        className="fill-gold-soft font-ui"
        dominantBaseline="alphabetic"
      >
        {text}
      </text>
      <line
        x1={band.minX}
        x2={band.maxX}
        y1={y + 0.12}
        y2={y + 0.12}
        stroke="var(--color-stage-line)"
        strokeWidth={0.03}
      />
    </g>
  );
}

/** Plan view of the screen: a straight line, or an arc when the screen is curved. */
function screenPath(model: SeatModel): string {
  const half = model.screenWidthM / 2;
  const radius = model.screenCurvatureRadiusM;
  if (!radius) return `M ${-half} 0 L ${half} 0`;
  const edgeZ = radius * (1 - Math.cos(half / radius));
  // Quadratic through the centre (0, 0), edges towards the audience (up in the drawing).
  return `M ${-half} ${planY(edgeZ)} Q 0 ${planY(-edgeZ)} ${half} ${planY(edgeZ)}`;
}
