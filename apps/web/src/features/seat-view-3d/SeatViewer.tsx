import { useQueryClient } from '@tanstack/react-query';
import { formatMoney, type Layout, type ShowDetail } from '@theatre-buddy/contracts';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { MotionConfig, motion } from 'framer-motion';
import { useParams } from 'react-router';
import { catalogKeys } from '../../api/catalog';
import type { MapSeat, SeatModel } from '../seat-map/model';
import { neighbour } from '../seat-map/selection';
import type { ViewMode } from './camera/CameraRig';
import { seatCameraPose } from './camera/seatCamera';
import { SightlineDiagram } from './fallback/SightlineDiagram';
import { loadAuditoriumCanvas } from './loadCanvas';
import { ControlsHint, Legend3D, SeatBadge, YourSeats } from './overlays/ViewerHud';
import { ViewMetricsPanel } from './overlays/ViewMetricsPanel';
import { detectQuality, probeWebGL, qualitySettings } from './quality/quality';
import { audienceCaption, audienceSeats } from './scene/audience-seats';
import { buildSceneData } from './scene/scene-data';
import { Button } from '../../design-system/Button';
import { StageAlert } from './stage-ui';
import { useFullscreen } from './useFullscreen';
import { useReducedMotion } from './useReducedMotion';
import { ViewerErrorBoundary } from './ViewerErrorBoundary';
import { ViewerSkeleton } from './ViewerSkeleton';
import { GLASS, ViewerToolbar } from './ViewerToolbar';

const AuditoriumCanvas = lazy(loadAuditoriumCanvas);

interface SeatViewerProps {
  layout: Layout;
  model: SeatModel;
  /** The seat label from the URL (`?view=B7`). */
  label: string;
  selected: ReadonlySet<string>;
  /** Last message from the selection rules, e.g. "B6 is not available." */
  notice: string | null;
  /**
   * The film's poster (TMDB URL), shown on the 3D screen. Optional: when left out, the
   * viewer looks up the show of the current `/shows/:showId` route in the query cache;
   * `null` means "no poster" (the screen glows).
   */
  posterUrl?: string | null;
  /** The film's title, written on the screen beside the poster. */
  filmTitle?: string;
  onChangeSeat: (seat: MapSeat) => void;
  onToggleSelect: (seat: MapSeat) => void;
  onClose: () => void;
}

/** The show of the current route, if the page has already loaded it. */
function useCachedShow(): ShowDetail | undefined {
  const { showId } = useParams();
  const client = useQueryClient();
  return showId ? client.getQueryData<ShowDetail>(catalogKeys.show(showId)) : undefined;
}

/**
 * The 3D seat view (docs/05), on the black stage (docs/13 §2): toolbar, the lazily loaded
 * canvas (or the diagram fallback without WebGL), and the metrics panel. Owns the viewer
 * state; the 2D container owns the seat and the selection, so both views always agree.
 */
export function SeatViewer(props: SeatViewerProps) {
  const { layout, model, label } = props;
  const seat = model.seats.find((s) => s.label === label) ?? null;
  const layoutSeat = seat ? layout.seats.find((s) => s.id === seat.id) : undefined;
  const cachedShow = useCachedShow();
  const posterUrl = props.posterUrl !== undefined ? props.posterUrl : cachedShow?.event.posterUrl;
  const filmTitle = props.filmTitle ?? cachedShow?.event.title;
  const poster = useMemo(() => ({ url: posterUrl, title: filmTitle }), [posterUrl, filmTitle]);

  const scene = useMemo(() => buildSceneData(layout), [layout]);
  const pose = useMemo(
    () => (layoutSeat ? seatCameraPose(layout, layoutSeat) : null),
    [layout, layoutSeat],
  );
  // The camera's destination: the seat's eye, facing the screen, and the seat's own
  // rotation (the approach comes in from behind the seat along it).
  const seatPose = useMemo(
    () =>
      pose?.ok && layoutSeat
        ? {
            eye: pose.eye,
            target: pose.target,
            rotationY: (layoutSeat.rotationYDeg * Math.PI) / 180,
          }
        : null,
    [pose, layoutSeat],
  );
  const [probe] = useState(probeWebGL);
  const quality = useMemo(() => qualitySettings(detectQuality(probe)), [probe]);
  const reducedMotion = useReducedMotion();

  const [mode, setMode] = useState<ViewMode>('seat');
  const [resetToken, setResetToken] = useState(0);
  const [fitScreen, setFitScreen] = useState(false);
  const [showAudience, setShowAudience] = useState(false);
  const [ready, setReady] = useState(false);
  const [crashed, setCrashed] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const [dimmed, setDimmed] = useState(false);

  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const fullscreen = useFullscreen(root);

  // Move focus into the viewer when it opens, so keyboard and screen-reader users land here.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, []);

  const previous = seat ? neighbour(model, seat, 'left') : undefined;
  const next = seat ? neighbour(model, seat, 'right') : undefined;
  const { onChangeSeat } = props;
  const onPick = useCallback(
    (seatId: string) => {
      const picked = model.byId.get(seatId);
      if (picked) onChangeSeat(picked);
    },
    [model, onChangeSeat],
  );
  const onTransition = useCallback(
    (state: { active: boolean; dim: boolean }) => {
      setDimmed(state.active && state.dim);
    },
    [setDimmed],
  );
  const onReady = useCallback(() => setReady(true), [setReady]);
  const onContextLost = useCallback(() => setContextLost(true), [setContextLost]);
  const restart = useCallback(() => {
    setContextLost(false);
    setReady(false);
    setCanvasKey((key) => key + 1);
  }, [setContextLost, setReady, setCanvasKey]);

  const audience = useMemo(() => {
    if (!showAudience || !scene.ok) return null;
    return audienceSeats({
      seatIds: scene.data.seats.groups.flatMap((g) => g.seatIds),
      stateOf: (id) => model.byId.get(id)?.state,
      selected: props.selected,
      viewSeatId: seat?.id ?? null,
    });
  }, [showAudience, scene, model, props.selected, seat]);

  // Arrow keys step through the row (Page Up / Page Down too); inside the 3D view the
  // arrows turn the camera instead (the canvas handles and stops them).
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const back = event.key === 'ArrowLeft' || event.key === 'PageUp';
    const forward = event.key === 'ArrowRight' || event.key === 'PageDown';
    if (!back && !forward) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select')) return;
    const to = back ? previous : next;
    event.preventDefault();
    if (to) onChangeSeat(to);
  }

  // The selection, in seat-map order, for the "your seats" chips (2D and 3D always agree).
  const yourSeats = useMemo(
    () => model.seats.filter((s) => props.selected.has(s.id) || s.state === 'M'),
    [model, props.selected],
  );

  const threeD = probe.supported && scene.ok && !crashed;
  const seatViewAvailable = pose?.ok === true;
  const viewMode: ViewMode = seatViewAvailable ? mode : 'overview';
  const chrome = `transition-opacity ease-in-out motion-reduce:transition-none ${
    dimmed ? 'opacity-15 duration-[900ms]' : 'opacity-100 duration-[600ms]'
  }`;
  const hint =
    viewMode === 'seat'
      ? 'Drag or use the arrow keys to look around · Page Up / Page Down change seat'
      : 'Drag to orbit, scroll or pinch to zoom · click a seat to sit in it';

  return (
    <MotionConfig reducedMotion="user">
      {/* House lights down: the page around the viewer fades while the camera flies. */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-30 bg-stage transition-opacity ease-in-out motion-reduce:transition-none ${
          dimmed ? 'opacity-85 duration-[900ms]' : 'opacity-0 duration-[600ms]'
        }`}
      />
      <motion.section
        ref={root}
        aria-labelledby="seat-view-title"
        onKeyDown={onKeyDown}
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className={`focus-on-dark @container flex scroll-mt-32 flex-col gap-4 bg-stage p-3 text-bone sm:p-4 ${
          // Above the sticky top bar (z-30) only when it covers the page as an overlay;
          // in the page it scrolls under the bar like everything else.
          fullscreen.overlay ? 'fixed inset-0 z-40 overflow-auto' : 'relative rounded-xl'
        } ${fullscreen.active ? 'h-full' : ''}`}
      >
        <header className={`flex flex-wrap items-center justify-between gap-3 ${chrome}`}>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.18em] text-bone-muted uppercase">
              Seat preview
            </p>
            <h2
              id="seat-view-title"
              ref={heading}
              tabIndex={-1}
              className="font-display text-2xl text-bone outline-none sm:text-3xl"
            >
              {seat ? `View from ${seat.label}` : `View from ${label}`}
            </h2>
            {seat && (
              <p className="mt-0.5 text-sm text-bone-muted">
                Row {seat.rowLabel}, seat {seat.number}, {seat.categoryName}
                {seat.price && seat.state === 'A' ? ', ' : ''}
                {seat.price && seat.state === 'A' ? (
                  <span className="font-mono text-bone">{formatMoney(seat.price)}</span>
                ) : null}
                {seat.state === 'M' ? ', reserved for you' : ''}
                {seat.state !== 'A' && seat.state !== 'M' && !props.selected.has(seat.id)
                  ? ', not available'
                  : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={props.onClose}
            className={`inline-flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold text-bone transition-colors hover:bg-white/10 ${GLASS}`}
          >
            <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
              <path
                d="M10 3 5 8l5 5"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Back to the seat map
          </button>
        </header>

        {!seat || !layoutSeat ? (
          <StageAlert tone="danger" title={`There is no seat ${label} in this hall`}>
            Go back to the seat map and choose a seat to see the view from it.
          </StageAlert>
        ) : (
          <>
            {pose && !pose.ok && (
              <StageAlert tone="danger" title="Seat view isn't available for this seat">
                {pose.reason} The overview still shows where it is.
              </StageAlert>
            )}

            {threeD && scene.ok ? (
              <div
                className={`relative w-full overflow-hidden rounded-xl bg-[#040507] ring-1 ring-white/8 ${
                  fullscreen.active ? 'min-h-[50dvh] flex-1' : 'h-[min(72dvh,680px)] min-h-96'
                }`}
              >
                <ViewerErrorBoundary key={canvasKey} onError={() => setCrashed(true)}>
                  <Suspense fallback={<ViewerSkeleton layout={layout} step="code" />}>
                    <AuditoriumCanvas
                      key={canvasKey}
                      layout={layout}
                      scene={scene.data}
                      seats={model.byId}
                      selected={props.selected}
                      viewSeatId={seat.id}
                      mode={viewMode}
                      seatPose={seatPose}
                      resetToken={resetToken}
                      fitScreen={fitScreen && viewMode === 'seat'}
                      showAudience={showAudience}
                      quality={quality}
                      reducedMotion={reducedMotion}
                      poster={poster}
                      {...(audience ? { audienceSeatIds: audience.seatIds } : {})}
                      onFitScreen={setFitScreen}
                      label={`3D view ${viewMode === 'seat' ? `from ${seat.label}` : 'of the hall'}. ${hint}.`}
                      onPick={onPick}
                      onTransition={onTransition}
                      onReady={onReady}
                      onContextLost={onContextLost}
                      onContextRestored={restart}
                    />
                    {!ready && <ViewerSkeleton layout={layout} step="scene" />}
                  </Suspense>
                </ViewerErrorBoundary>

                {/* Floating controls: they step aside while the camera flies. */}
                <motion.div
                  className="pointer-events-none absolute inset-0 flex flex-col justify-between gap-3 p-2.5 sm:p-3.5"
                  animate={{ opacity: dimmed ? 0 : 1 }}
                  transition={{ duration: dimmed ? 0.35 : 0.6, ease: 'easeOut' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col items-start gap-2">
                      <SeatBadge seat={seat} selected={props.selected.has(seat.id)} />
                      <YourSeats seats={yourSeats} viewingId={seat.id} onView={onChangeSeat} />
                    </div>
                    <div className="hidden flex-col items-end gap-2 @lg:flex">
                      <Legend3D />
                      {fitScreen && viewMode === 'seat' && (
                        <p className={`rounded-full px-3 py-1 text-xs text-bone ${GLASS}`}>
                          Fit screen: wider than your eyes see, to show the whole picture
                        </p>
                      )}
                      {audience && (
                        <p className={`max-w-xs rounded-xl px-3 py-1 text-xs text-bone ${GLASS}`}>
                          {audienceCaption(audience)}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    {ready && <ControlsHint text={hint} />}
                    <ViewerToolbar
                      previousLabel={previous?.label ?? null}
                      nextLabel={next?.label ?? null}
                      onPrevious={() => previous && onChangeSeat(previous)}
                      onNext={() => next && onChangeSeat(next)}
                      camera={{
                        mode: viewMode,
                        seatViewAvailable,
                        onMode: setMode,
                        onReset: () => setResetToken((t) => t + 1),
                        fitScreen,
                        onFitScreen: () => setFitScreen((on) => !on),
                        showAudience,
                        onShowAudience: () => setShowAudience((on) => !on),
                      }}
                      fullscreen={{ active: fullscreen.active, onToggle: fullscreen.toggle }}
                    />
                  </div>
                </motion.div>

                {contextLost && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-stage/95 p-6 text-center">
                    <p className="font-semibold text-bone">The 3D view was paused</p>
                    <p className="max-w-sm text-sm text-bone-muted">
                      The browser took back the graphics memory, which often happens when a tab is
                      in the background.
                    </p>
                    <Button variant="primary" onClick={restart}>
                      Restart the 3D view
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className={chrome}>
                  <ViewerToolbar
                    previousLabel={previous?.label ?? null}
                    nextLabel={next?.label ?? null}
                    onPrevious={() => previous && onChangeSeat(previous)}
                    onNext={() => next && onChangeSeat(next)}
                    camera={null}
                    fullscreen={{ active: fullscreen.active, onToggle: fullscreen.toggle }}
                  />
                </div>
                <p className="text-sm text-bone-muted">
                  {!scene.ok
                    ? `${scene.reason} Here is what we can show from the seat's position.`
                    : crashed
                      ? "The 3D view couldn't start on this device, so here is a diagram of the view instead."
                      : "This browser can't show 3D graphics, so here is a diagram of the view instead."}
                </p>
                {pose?.ok && <SightlineDiagram layout={layout} seat={layoutSeat} />}
              </div>
            )}

            <div className={`flex flex-wrap items-center gap-3 ${chrome}`}>
              <SelectButton
                seat={seat}
                selected={props.selected.has(seat.id)}
                onToggle={props.onToggleSelect}
              />
              <p role="status" aria-live="polite" className="text-sm text-signal">
                {props.notice}
              </p>
            </div>

            <div className={chrome}>
              {pose?.ok ? (
                <ViewMetricsPanel seat={layoutSeat} />
              ) : (
                <p className="text-sm text-bone-muted">
                  View measurements aren't shown because this seat's position is invalid.
                </p>
              )}
            </div>
          </>
        )}
      </motion.section>
    </MotionConfig>
  );
}

function SelectButton({
  seat,
  selected,
  onToggle,
}: {
  seat: MapSeat;
  selected: boolean;
  onToggle: (seat: MapSeat) => void;
}) {
  if (selected) {
    return (
      <Button variant="stage" onClick={() => onToggle(seat)}>
        Remove {seat.label} from your selection
      </Button>
    );
  }
  if (seat.state === 'M') {
    return (
      <p className="flex items-center gap-2 text-sm font-semibold text-bone">
        <span aria-hidden="true" className="size-2.5 rounded-full bg-seat-blue" />
        {seat.label} is reserved for you.
      </p>
    );
  }
  return (
    <Button variant="primary" disabled={seat.state !== 'A'} onClick={() => onToggle(seat)}>
      Select {seat.label}
    </Button>
  );
}
