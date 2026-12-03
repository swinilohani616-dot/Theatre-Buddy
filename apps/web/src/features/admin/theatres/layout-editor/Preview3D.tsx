import type { Layout } from '@theatre-buddy/contracts';
import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { Button } from '../../../../design-system/Button';
import type { SeatModel } from '../../../seat-map/model';
import { loadAuditoriumCanvas } from '../../../seat-view-3d/loadCanvas';
import { detectQuality, probeWebGL, qualitySettings } from '../../../seat-view-3d/quality/quality';
import { buildSceneData } from '../../../seat-view-3d/scene/scene-data';
import { useReducedMotion } from '../../../seat-view-3d/useReducedMotion';
import { ViewerErrorBoundary } from '../../../seat-view-3d/ViewerErrorBoundary';
import { ViewerSkeleton } from '../../../seat-view-3d/ViewerSkeleton';

/** Same lazy chunk as the customer 3D view: Three.js is only downloaded when this opens. */
const AuditoriumCanvas = lazy(loadAuditoriumCanvas);

const NONE: ReadonlySet<string> = new Set();
const noop = () => {};

/**
 * Orbit view of the draft hall (docs/05): risers, screen, seats and obstructions built from
 * the unsaved spec. Without WebGL, or when the scene cannot be built, it explains why.
 */
export function Preview3D({
  layout,
  model,
  onPick,
}: {
  layout: Layout;
  model: SeatModel;
  onPick: (seatId: string) => void;
}) {
  const scene = useMemo(() => buildSceneData(layout), [layout]);
  const [probe] = useState(probeWebGL);
  const quality = useMemo(() => qualitySettings(detectQuality(probe)), [probe]);
  const reducedMotion = useReducedMotion();
  const [ready, setReady] = useState(false);
  const [crashed, setCrashed] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const [resetToken, setResetToken] = useState(0);
  const onReady = useCallback(() => setReady(true), []);
  const restart = useCallback(() => {
    setReady(false);
    setCrashed(false);
    setCanvasKey((key) => key + 1);
  }, []);

  if (!probe.supported) {
    return (
      <p className="py-16 text-center text-sm text-projector-muted">
        This browser can't show 3D graphics. The 2D seat map shows the same layout.
      </p>
    );
  }
  if (!scene.ok) {
    return <p className="py-16 text-center text-sm text-projector-muted">{scene.reason}</p>;
  }
  if (crashed) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center text-sm">
        <p className="text-projector-muted">The 3D view couldn't start on this device.</p>
        <Button variant="secondary" onClick={restart}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        <Button variant="ghost" className="px-2 py-1" onClick={() => setResetToken((t) => t + 1)}>
          Reset camera
        </Button>
      </div>
      <div className="relative h-[min(60dvh,520px)] min-h-72 w-full overflow-hidden rounded-md bg-house-950">
        <ViewerErrorBoundary key={canvasKey} onError={() => setCrashed(true)}>
          <Suspense fallback={<ViewerSkeleton layout={layout} step="code" />}>
            <AuditoriumCanvas
              layout={layout}
              scene={scene.data}
              seats={model.byId}
              selected={NONE}
              viewSeatId={null}
              mode="overview"
              seatPose={null}
              resetToken={resetToken}
              fitScreen={false}
              showAudience={false}
              quality={quality}
              reducedMotion={reducedMotion}
              label="3D preview of the draft layout. Drag to orbit; select a seat to edit its row."
              onPick={onPick}
              onTransition={noop}
              onReady={onReady}
              onContextLost={restart}
              onContextRestored={restart}
            />
            {!ready && <ViewerSkeleton layout={layout} step="scene" />}
          </Suspense>
        </ViewerErrorBoundary>
      </div>
    </div>
  );
}
