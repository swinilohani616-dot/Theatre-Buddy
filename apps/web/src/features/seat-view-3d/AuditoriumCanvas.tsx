import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import { useEffect, useMemo, useRef } from 'react';
import type { MapSeat } from '../seat-map/model';
import { CameraRig, type ViewMode } from './camera/CameraRig';
import { SEAT_FOV_DEG } from './camera/constraints';
import { overviewPose } from './camera/seatCamera';
import type { QualitySettings } from './quality/quality';
import { AudienceHeads } from './scene/AudienceHeads';
import { Elements } from './scene/Elements';
import { Hall } from './scene/Hall';
import { Lighting } from './scene/Lighting';
import { Risers } from './scene/Risers';
import type { SceneData } from './scene/scene-data';
import { Screen } from './scene/Screen';
import { SCENE_COLOURS, seatTransform } from './scene/seat-instances';
import { SeatInstances } from './scene/SeatInstances';
import { ViewedSeatMarker } from './scene/ViewedSeatMarker';
import type { Layout } from '@theatre-buddy/contracts';

/**
 * The lazily loaded 3D view (docs/05 §5): everything that needs Three.js lives behind this
 * module's dynamic import, so the 2D seat map never downloads it. The scene is built
 * procedurally from the layout payload and rendered on demand (only when something moves).
 */
export interface AuditoriumCanvasProps {
  layout: Layout;
  scene: SceneData;
  seats: ReadonlyMap<string, MapSeat>;
  selected: ReadonlySet<string>;
  viewSeatId: string | null;
  mode: ViewMode;
  seatPose: { eye: Vec3; target: Vec3 } | null;
  resetToken: number;
  fitScreen: boolean;
  showAudience: boolean;
  quality: QualitySettings;
  reducedMotion: boolean;
  label: string;
  onPick: (seatId: string) => void;
  onTransition: (state: { active: boolean; dim: boolean }) => void;
  onReady: () => void;
  onContextLost: () => void;
  onContextRestored: () => void;
}

export default function AuditoriumCanvas(props: AuditoriumCanvasProps) {
  const { layout, scene, quality } = props;
  const overview = useMemo(() => overviewPose(layout), [layout]);
  const viewed = layout.seats.find((s) => s.id === props.viewSeatId);
  const marker = useMemo(() => (viewed ? seatTransform(viewed) : null), [viewed]);

  return (
    <div className="absolute inset-0 touch-none" role="img" aria-label={props.label}>
      <Canvas
        frameloop="demand"
        dpr={quality.dpr}
        flat
        gl={{ antialias: quality.antialias, powerPreference: 'high-performance' }}
        camera={{
          fov: SEAT_FOV_DEG,
          near: 0.05,
          far: 400,
          position: [overview.position.x, overview.position.y, overview.position.z],
        }}
      >
        <color attach="background" args={[SCENE_COLOURS.house950]} />
        <ContextWatch onLost={props.onContextLost} onRestored={props.onContextRestored} />
        <FirstFrame onReady={props.onReady} />
        <Lighting />
        <Hall hall={scene.hall} />
        <Risers steps={scene.steps} />
        <Screen screen={scene.screen} columns={quality.curvedScreenColumns} />
        <Elements elements={scene.elements} />
        <SeatInstances
          groups={scene.seats.groups}
          seats={props.seats}
          selected={props.selected}
          onPick={props.onPick}
        />
        <ViewedSeatMarker transform={props.mode === 'overview' ? marker : null} />
        {props.showAudience && (
          <AudienceHeads
            heads={scene.heads}
            excludeSeatId={props.viewSeatId}
            segments={quality.headSegments}
          />
        )}
        <CameraRig
          mode={props.mode}
          seatId={props.viewSeatId}
          seatPose={props.seatPose}
          overview={overview}
          hall={scene.hall}
          screen={scene.screen}
          resetToken={props.resetToken}
          fitScreen={props.fitScreen}
          reducedMotion={props.reducedMotion}
          onTransition={props.onTransition}
        />
      </Canvas>
    </div>
  );
}

/** Mobile browsers drop WebGL contexts when backgrounded; report loss and recovery. */
function ContextWatch({ onLost, onRestored }: { onLost: () => void; onRestored: () => void }) {
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    const lost = (event: Event) => {
      event.preventDefault(); // allows the browser to restore the context
      onLost();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [canvas, onLost, onRestored]);
  return null;
}

/** Tells the viewer once the first frame has been drawn. */
function FirstFrame({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    onReady();
  });
  return null;
}
