import { Environment, Lightformer } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing';
import type { Layout } from '@theatre-buddy/contracts';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import { ToneMappingMode } from 'postprocessing';
import { useEffect, useMemo, useRef } from 'react';
import { ACESFilmicToneMapping } from 'three';
import type { MapSeat } from '../seat-map/model';
import { CameraRig, type ViewMode } from './camera/CameraRig';
import { SEAT_FOV_DEG } from './camera/constraints';
import { overviewPose } from './camera/seatCamera';
import type { QualitySettings } from './quality/quality';
import { Audience } from './scene/Audience';
import { audienceSeats } from './scene/audience-seats';
import { Elements } from './scene/Elements';
import { Hall } from './scene/Hall';
import { Lighting, StaticShadows } from './scene/Lighting';
import { categoryTones, ROOM } from './scene/palette';
import { Risers } from './scene/Risers';
import type { SceneData } from './scene/scene-data';
import { Screen } from './scene/Screen';
import { SeatHalos } from './scene/SeatHalos';
import { seatTransform } from './scene/seat-instances';
import { SeatInstances } from './scene/SeatInstances';
import { ViewedSeatMarker } from './scene/ViewedSeatMarker';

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
  /** The seated eye, the point it looks at (screen centre) and the seat's rotation. */
  seatPose: { eye: Vec3; target: Vec3; rotationY?: number } | null;
  resetToken: number;
  fitScreen: boolean;
  showAudience: boolean;
  quality: QualitySettings;
  reducedMotion: boolean;
  label: string;
  /** The film on the screen: its poster (a TMDB URL) and title. Optional; glow without. */
  poster?: { url: string | null | undefined; title: string | undefined } | null;
  /** Seats to fill with audience silhouettes; computed from the seat states when omitted. */
  audienceSeatIds?: readonly string[];
  /** Keyboard "+" / "−" from a seat turn "Fit screen" off / on. */
  onFitScreen?: (on: boolean) => void;
  onPick: (seatId: string) => void;
  onTransition: (state: { active: boolean; dim: boolean }) => void;
  onReady: () => void;
  onContextLost: () => void;
  onContextRestored: () => void;
}

/** Halls with more seats than this draw the simpler seat model on every tier. */
const DETAILED_SEAT_LIMIT = 1200;
/** The darkness of the room beyond the light: background and haze. */
const DARK = '#040507';

export default function AuditoriumCanvas(props: AuditoriumCanvasProps) {
  const { layout, scene, quality } = props;
  const keyTarget = useRef<HTMLDivElement>(null);
  const overview = useMemo(() => overviewPose(layout), [layout]);
  const viewed = layout.seats.find((s) => s.id === props.viewSeatId);
  const marker = useMemo(() => (viewed ? seatTransform(viewed) : null), [viewed]);
  const tones = useMemo(() => categoryTones(props.seats.values()), [props.seats]);
  const seatIds = useMemo(() => scene.seats.groups.flatMap((g) => g.seatIds), [scene]);
  const audience = useMemo(() => {
    if (!props.showAudience) return [];
    if (props.audienceSeatIds) return props.audienceSeatIds;
    return audienceSeats({
      seatIds,
      stateOf: (id) => props.seats.get(id)?.state,
      selected: props.selected,
      viewSeatId: props.viewSeatId,
    }).seatIds;
  }, [
    props.showAudience,
    props.audienceSeatIds,
    seatIds,
    props.seats,
    props.selected,
    props.viewSeatId,
  ]);
  // Every seat that is yours (selected now, or reserved for you) gets the blue accent light.
  const mine = useMemo(
    () =>
      layout.seats
        .filter(
          (s) =>
            scene.seats.index.has(s.id) &&
            (props.selected.has(s.id) || props.seats.get(s.id)?.state === 'M'),
        )
        .map(seatTransform),
    [layout, props.seats, props.selected, scene],
  );
  const rich = quality.postprocessing;
  const shadowVersion = `${layout.id}:${detail(quality, seatIds.length)}:${audience.length}`;
  const seatDetail = detail(quality, seatIds.length);
  const lit: ViewMode = props.mode === 'seat' && props.seatPose ? 'seat' : 'overview';

  return (
    <div
      ref={keyTarget}
      className="absolute inset-0 touch-none outline-none focus-visible:ring-2 focus-visible:ring-bone focus-visible:ring-inset"
      role="application"
      aria-roledescription="3D view"
      aria-label={props.label}
      tabIndex={0}
    >
      <Canvas
        frameloop="demand"
        dpr={quality.dpr}
        shadows={quality.shadows ? 'percentage' : false}
        gl={{
          // The composer multisamples on the high tier; the canvas itself needn't.
          antialias: quality.antialias && !rich,
          powerPreference: 'high-performance',
          toneMapping: ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
        }}
        camera={{
          fov: SEAT_FOV_DEG,
          near: 0.05,
          far: 400,
          position: [overview.position.x, overview.position.y, overview.position.z],
        }}
      >
        <color attach="background" args={[DARK]} />
        {/* A faint haze: depth in the dark, and the projector beam reads through it. */}
        <fogExp2 attach="fog" args={[DARK, 0.011]} />
        <ContextWatch onLost={props.onContextLost} onRestored={props.onContextRestored} />
        <FirstFrame onReady={props.onReady} />
        <Lighting
          mode={lit}
          reducedMotion={props.reducedMotion}
          hall={scene.hall}
          downlights={scene.dressing.downlights}
          rich={quality.shadows}
          shadowMapSize={quality.shadowMapSize}
        />
        {quality.shadows && <StaticShadows version={shadowVersion} />}
        {rich && <RoomReflections />}
        <Hall
          hall={scene.hall}
          dressing={scene.dressing}
          washes={quality.atmosphere}
          shadows={quality.shadows}
        />
        <Risers
          steps={scene.steps}
          dressing={scene.dressing}
          washes={quality.atmosphere}
          shadows={quality.shadows}
        />
        <Screen
          screen={scene.screen}
          hall={scene.hall}
          columns={quality.curvedScreenColumns}
          poster={props.poster ?? null}
          textureWidth={quality.screenTextureWidth}
          rich={quality.shadows}
        />
        <Elements elements={scene.elements} />
        <SeatInstances
          groups={scene.seats.groups}
          seats={props.seats}
          selected={props.selected}
          tones={tones}
          detail={seatDetail}
          shadows={quality.shadows}
          onPick={props.onPick}
        />
        <SeatHalos transforms={mine} />
        <ViewedSeatMarker transform={props.mode === 'overview' ? marker : null} />
        {props.showAudience && scene.people && (
          <Audience people={scene.people} seatIds={audience} segments={quality.headSegments} />
        )}
        <CameraRig
          mode={props.mode}
          seatId={props.viewSeatId}
          seatPose={props.seatPose}
          layout={layout}
          hall={scene.hall}
          screen={scene.screen}
          resetToken={props.resetToken}
          fitScreen={props.fitScreen}
          reducedMotion={props.reducedMotion}
          keyTarget={keyTarget}
          {...(props.onFitScreen ? { onFitScreen: props.onFitScreen } : {})}
          onTransition={props.onTransition}
        />
        {rich && (
          <EffectComposer multisampling={4}>
            <N8AO
              halfRes
              quality="performance"
              aoRadius={0.7}
              distanceFalloff={0.5}
              intensity={2.4}
              color={DARK}
            />
            <Bloom
              mipmapBlur
              luminanceThreshold={1}
              luminanceSmoothing={0.25}
              intensity={0.6}
              radius={0.72}
            />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <Vignette offset={0.28} darkness={0.5} />
          </EffectComposer>
        )}
      </Canvas>
    </div>
  );
}

function detail(quality: QualitySettings, seats: number): 'high' | 'low' {
  return quality.seatDetail === 'high' && seats <= DETAILED_SEAT_LIMIT ? 'high' : 'low';
}

/**
 * Reflections for the satin and metal finishes (armrest covers, cupholders, seat sheen),
 * from a tiny environment rendered once in the scene itself (no downloaded HDRI): the
 * screen's teal glow ahead, warm LED strips either side, downlights above.
 */
function RoomReflections() {
  return (
    <Environment frames={1} resolution={64} environmentIntensity={0.22}>
      <color attach="background" args={[DARK]} />
      <Lightformer
        form="rect"
        color={ROOM.screenLight}
        intensity={2.5}
        scale={[12, 5, 1]}
        position={[0, 3, -10]}
      />
      {[-1, 1].map((side) => (
        <group key={side}>
          {[-6, -2, 2, 6].map((z) => (
            <Lightformer
              key={z}
              form="rect"
              color={ROOM.led}
              intensity={3}
              scale={[0.15, 4, 1]}
              position={[side * 8, 2.5, z]}
              rotation={[0, (-side * Math.PI) / 2, 0]}
            />
          ))}
        </group>
      ))}
      <Lightformer
        form="circle"
        color={ROOM.downlight}
        intensity={2}
        scale={1.2}
        position={[0, 9, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      />
    </Environment>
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
