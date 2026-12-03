import { formatMoney, type Layout } from '@theatre-buddy/contracts';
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
import { Button } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import type { MapSeat, SeatModel } from '../seat-map/model';
import { neighbour } from '../seat-map/selection';
import type { ViewMode } from './camera/CameraRig';
import { seatCameraPose } from './camera/seatCamera';
import { SightlineDiagram } from './fallback/SightlineDiagram';
import { loadAuditoriumCanvas } from './loadCanvas';
import { ViewMetricsPanel } from './overlays/ViewMetricsPanel';
import { detectQuality, probeWebGL, qualitySettings } from './quality/quality';
import { buildSceneData } from './scene/scene-data';
import { useFullscreen } from './useFullscreen';
import { useReducedMotion } from './useReducedMotion';
import { ViewerErrorBoundary } from './ViewerErrorBoundary';
import { ViewerSkeleton } from './ViewerSkeleton';
import { ViewerToolbar } from './ViewerToolbar';

const AuditoriumCanvas = lazy(loadAuditoriumCanvas);

interface SeatViewerProps {
  layout: Layout;
  model: SeatModel;
  /** The seat label from the URL (`?view=B7`). */
  label: string;
  selected: ReadonlySet<string>;
  /** Last message from the selection rules, e.g. "B6 is not available." */
  notice: string | null;
  onChangeSeat: (seat: MapSeat) => void;
  onToggleSelect: (seat: MapSeat) => void;
  onClose: () => void;
}

/**
 * The 3D seat view (docs/05): toolbar, the lazily loaded canvas (or the diagram fallback
 * without WebGL), and the metrics panel. Owns the viewer state; the 2D container owns the
 * seat and the selection, so both views always agree.
 */
export function SeatViewer(props: SeatViewerProps) {
  const { layout, model, label } = props;
  const seat = model.seats.find((s) => s.label === label) ?? null;
  const layoutSeat = seat ? layout.seats.find((s) => s.id === seat.id) : undefined;

  const scene = useMemo(() => buildSceneData(layout), [layout]);
  const pose = useMemo(
    () => (layoutSeat ? seatCameraPose(layout, layoutSeat) : null),
    [layout, layoutSeat],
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
  const onTransition = useCallback((state: { active: boolean; dim: boolean }) => {
    setDimmed(state.active && state.dim);
  }, []);
  const onReady = useCallback(() => setReady(true), []);
  const onContextLost = useCallback(() => setContextLost(true), []);
  const restart = useCallback(() => {
    setContextLost(false);
    setReady(false);
    setCanvasKey((key) => key + 1);
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select')) return;
    const to = event.key === 'ArrowLeft' ? previous : next;
    event.preventDefault();
    if (to) onChangeSeat(to);
  }

  const threeD = probe.supported && scene.ok && !crashed;
  const seatViewAvailable = pose?.ok === true;
  const viewMode: ViewMode = seatViewAvailable ? mode : 'overview';
  const chrome = `transition-opacity ease-in-out motion-reduce:transition-none ${
    dimmed ? 'opacity-15 duration-[900ms]' : 'opacity-100 duration-[600ms]'
  }`;

  return (
    <>
      {/* House lights down: the page around the viewer fades while the camera flies. */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-30 bg-house-950 transition-opacity ease-in-out motion-reduce:transition-none ${
          dimmed ? 'opacity-85 duration-[900ms]' : 'opacity-0 duration-[600ms]'
        }`}
      />
      <section
        ref={root}
        aria-labelledby="seat-view-title"
        onKeyDown={onKeyDown}
        className={`z-40 flex scroll-mt-4 flex-col gap-4 bg-house-900 p-4 ${
          fullscreen.overlay ? 'fixed inset-0 overflow-auto' : 'relative rounded-lg'
        } ${fullscreen.active ? 'h-full' : ''}`}
      >
        <header className={`flex flex-wrap items-start justify-between gap-3 ${chrome}`}>
          <div>
            <h2
              id="seat-view-title"
              ref={heading}
              tabIndex={-1}
              className="font-display text-2xl font-bold outline-none"
            >
              {seat ? `View from ${seat.label}` : `View from ${label}`}
            </h2>
            {seat && (
              <p className="text-sm text-projector-muted">
                Row {seat.rowLabel}, seat {seat.number}, {seat.categoryName}
                {seat.price && seat.state === 'A' ? `, ${formatMoney(seat.price)}` : ''}
                {seat.state === 'M' ? ', reserved for you' : ''}
                {seat.state !== 'A' && seat.state !== 'M' && !props.selected.has(seat.id)
                  ? ', not available'
                  : ''}
              </p>
            )}
          </div>
          <Button variant="secondary" onClick={props.onClose}>
            Back to the seat map
          </Button>
        </header>

        {!seat || !layoutSeat ? (
          <InlineAlert tone="danger" title={`There is no seat ${label} in this hall`}>
            Go back to the seat map and choose a seat to see the view from it.
          </InlineAlert>
        ) : (
          <>
            <div className={chrome}>
              <ViewerToolbar
                previousLabel={previous?.label ?? null}
                nextLabel={next?.label ?? null}
                onPrevious={() => previous && onChangeSeat(previous)}
                onNext={() => next && onChangeSeat(next)}
                camera={
                  threeD
                    ? {
                        mode: viewMode,
                        seatViewAvailable,
                        onMode: setMode,
                        onReset: () => setResetToken((t) => t + 1),
                        fitScreen,
                        onFitScreen: () => setFitScreen((on) => !on),
                        showAudience,
                        onShowAudience: () => setShowAudience((on) => !on),
                      }
                    : null
                }
                fullscreen={{ active: fullscreen.active, onToggle: fullscreen.toggle }}
              />
            </div>

            {pose && !pose.ok && (
              <InlineAlert tone="danger" title="Seat view isn't available for this seat">
                {pose.reason} The overview still shows where it is.
              </InlineAlert>
            )}

            {threeD && scene.ok ? (
              <div
                className={`relative w-full overflow-hidden rounded-md bg-house-950 ${
                  fullscreen.active ? 'min-h-[50dvh] flex-1' : 'h-[min(62dvh,560px)] min-h-72'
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
                      seatPose={pose?.ok ? { eye: pose.eye, target: pose.target } : null}
                      resetToken={resetToken}
                      fitScreen={fitScreen && viewMode === 'seat'}
                      showAudience={showAudience}
                      quality={quality}
                      reducedMotion={reducedMotion}
                      label={`3D view ${viewMode === 'seat' ? `from ${seat.label}` : 'of the hall'}. Drag to ${viewMode === 'seat' ? 'look around' : 'orbit'}; select a seat to view from it.`}
                      onPick={onPick}
                      onTransition={onTransition}
                      onReady={onReady}
                      onContextLost={onContextLost}
                      onContextRestored={restart}
                    />
                    {!ready && <ViewerSkeleton layout={layout} step="scene" />}
                  </Suspense>
                </ViewerErrorBoundary>
                {fitScreen && viewMode === 'seat' && (
                  <p className="absolute top-3 left-3 rounded-sm bg-house-950/80 px-2 py-1 text-xs text-projector">
                    Fit screen: wider than your eyes see, to show the whole picture
                  </p>
                )}
                {contextLost && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-house-950/95 p-6 text-center">
                    <p className="font-semibold">The 3D view was paused</p>
                    <p className="max-w-sm text-sm text-projector-muted">
                      The browser took back the graphics memory, which often happens when a tab is
                      in the background.
                    </p>
                    <Button onClick={restart}>Restart the 3D view</Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-projector-muted">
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
              <p role="status" aria-live="polite" className="text-sm text-danger">
                {props.notice}
              </p>
            </div>

            <div className={chrome}>
              {pose?.ok ? (
                <ViewMetricsPanel seat={layoutSeat} />
              ) : (
                <p className="text-sm text-projector-muted">
                  View measurements aren't shown because this seat's position is invalid.
                </p>
              )}
            </div>
          </>
        )}
      </section>
    </>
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
      <Button variant="secondary" onClick={() => onToggle(seat)}>
        Remove {seat.label} from your selection
      </Button>
    );
  }
  if (seat.state === 'M') {
    return <p className="text-sm text-aisle">{seat.label} is reserved for you.</p>;
  }
  return (
    <Button disabled={seat.state !== 'A'} onClick={() => onToggle(seat)}>
      Select {seat.label}
    </Button>
  );
}
