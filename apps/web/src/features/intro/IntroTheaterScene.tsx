import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import type { Layout } from '@theatre-buddy/contracts';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import { ToneMappingMode } from 'postprocessing';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  MeshStandardMaterial,
  Object3D,
  SRGBColorSpace,
  Vector3,
  type InstancedMesh,
} from 'three';
import { SEAT_FOV_DEG } from '../seat-view-3d/camera/constraints';
import { fitScreenFov, seatCameraPose } from '../seat-view-3d/camera/seatCamera';
import { detectQuality, probeWebGL, qualitySettings } from '../seat-view-3d/quality/quality';
import { Hall } from '../seat-view-3d/scene/Hall';
import { Lighting } from '../seat-view-3d/scene/Lighting';
import { Risers } from '../seat-view-3d/scene/Risers';
import { buildSceneData } from '../seat-view-3d/scene/scene-data';
import type { SeatTransform } from '../seat-view-3d/scene/seat-instances';
import { seatParts } from '../seat-view-3d/scene/seat-models';
import { screenMesh } from '../seat-view-3d/scene/screen-geometry';
import { CameraRig, type RigMode } from './CameraRig';
import { INTRO_3D } from './intro-config';
import { introLayout, pickedSeatIds } from './intro-hall';

/** The room beyond the light: warm near-black, as the page. */
const DARK = '#0b0a09';
const GOLD = '#C5A059';

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface IntroTheaterSceneProps {
  mode: RigMode;
  /**
   * Render continuously. Before the cross-fade the scene renders once (compiling its shaders
   * while the 2D card plays), so the card's animation keeps the whole frame budget.
   */
  running: boolean;
  reducedMotion: boolean;
  flightMs: number;
  pushMs: number;
  /** The first frame is on screen. */
  onReady: () => void;
  /** The camera reached the seat. */
  onArrive: () => void;
  /** Where the picture is on the page, in CSS pixels (the headline is laid over it). */
  onScreenRect: (rect: ScreenRect) => void;
}

/**
 * The intro's 3D cinema (lazily loaded): the intro hall built by the same scene builders as
 * the seat viewer (walls with warm LED strips, stepped floor, downlights), with a warm gold
 * picture instead of a poster, charcoal seats and the picked pair in gold.
 */
export default function IntroTheaterScene(props: IntroTheaterSceneProps) {
  const layout = introLayout();
  const scene = useMemo(() => {
    const result = buildSceneData(layout);
    if (!result.ok) throw new Error(result.reason);
    return result.data;
  }, [layout]);
  const quality = useMemo(() => qualitySettings(detectQuality(probeWebGL())), []);
  const rich = quality.postprocessing;
  /** Shaders compiled: rendering may start. */
  const [warm, setWarm] = useState(false);

  // The seated pose between the two picked seats.
  const pose = useMemo((): SeatPose => {
    const poses = pickedSeatIds.map((id) => {
      const seat = layout.seats.find((s) => s.id === id)!;
      const result = seatCameraPose(layout, seat);
      if (!result.ok) throw new Error(result.reason);
      return { ...result, rotationY: (seat.rotationYDeg * Math.PI) / 180 };
    });
    const eye = {
      x: (poses[0]!.eye.x + poses[1]!.eye.x) / 2,
      y: poses[0]!.eye.y,
      z: poses[0]!.eye.z,
    };
    return { eye, target: poses[0]!.target, rotationY: poses[0]!.rotationY };
  }, [layout]);

  return (
    <Canvas
      frameloop={!warm ? 'never' : props.reducedMotion || !props.running ? 'demand' : 'always'}
      dpr={[1, Math.min(INTRO_3D.maxDpr, quality.dpr[1])]}
      gl={{
        antialias: !rich,
        powerPreference: 'high-performance',
        toneMapping: ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
      }}
      camera={{ fov: SEAT_FOV_DEG, near: 0.05, far: 200 }}
      className="!absolute inset-0"
    >
      <color attach="background" args={[DARK]} />
      <fogExp2 attach="fog" args={[DARK, 0.03]} />
      <Warmup
        onReady={() => {
          setWarm(true);
          props.onReady();
        }}
      />
      <Lighting
        mode="seat"
        reducedMotion={props.reducedMotion}
        hall={scene.hall}
        downlights={scene.dressing.downlights}
      />
      <Hall hall={scene.hall} dressing={scene.dressing} washes={quality.atmosphere} />
      <Risers steps={scene.steps} dressing={scene.dressing} washes={quality.atmosphere} />
      <GoldScreen layout={layout} />
      <IntroSeats groups={scene.seats.groups} detail={quality.seatDetail} />
      <SeatedRig {...props} layout={layout} pose={pose} />
      <ScreenTracker layout={layout} active={props.mode !== 'top'} onRect={props.onScreenRect} />
      {rich && (
        <EffectComposer multisampling={2}>
          <Bloom
            mipmapBlur
            luminanceThreshold={0.85}
            luminanceSmoothing={0.3}
            intensity={0.85}
            radius={0.75}
          />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Vignette offset={0.3} darkness={0.55} />
        </EffectComposer>
      )}
    </Canvas>
  );
}

/**
 * Compiles the scene's shaders off the main thread where the browser allows it
 * (KHR_parallel_shader_compile), then draws one frame and reports ready. Until then the
 * canvas does not render, so the 2D card keeps animating smoothly while the 3D loads.
 */
function Warmup({ onReady }: { onReady: () => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const advance = useThree((s) => s.advance);
  const done = useRef(false);
  const ready = useRef(onReady);
  useEffect(() => {
    ready.current = onReady;
  });
  useEffect(() => {
    let cancelled = false;
    const finish = () => {
      if (cancelled || done.current) return;
      done.current = true;
      advance(performance.now());
      requestAnimationFrame(() => !cancelled && ready.current());
    };
    // Let the scene's meshes mount first, then compile everything at once.
    const id = requestAnimationFrame(() => {
      gl.compileAsync(scene, camera).then(finish, finish);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(id);
    };
  }, [gl, scene, camera, advance]);
  return null;
}

interface SeatPose {
  eye: Vec3;
  target: Vec3;
  rotationY: number;
}

function SeatedRig(props: IntroTheaterSceneProps & { layout: Layout; pose: SeatPose }) {
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  // On portrait phones, widen the view so most of the picture fits.
  const seatFov = useMemo(
    () =>
      Math.min(
        92,
        fitScreenFov(props.pose.eye, props.pose.target, props.layout.screen, aspect * 1.2),
      ),
    [props.pose, props.layout.screen, aspect],
  );
  return (
    <CameraRig
      layout={props.layout}
      eye={props.pose.eye}
      target={props.pose.target}
      rotationY={props.pose.rotationY}
      seatFov={seatFov}
      mode={props.mode}
      reducedMotion={props.reducedMotion}
      flightMs={props.flightMs}
      pushMs={props.pushMs}
      onArrive={props.onArrive}
    />
  );
}

/** A warm amber picture: dark in the middle (the headline sits there), glowing gold edges. */
function pictureTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const vertical = ctx.createLinearGradient(0, 0, 0, 256);
  vertical.addColorStop(0, '#3a2510');
  vertical.addColorStop(0.45, '#24170b');
  vertical.addColorStop(1, '#7a4f1e');
  ctx.fillStyle = vertical;
  ctx.fillRect(0, 0, 512, 256);
  const glow = ctx.createRadialGradient(256, 300, 20, 256, 220, 380);
  glow.addColorStop(0, 'rgba(232, 190, 120, 0.55)');
  glow.addColorStop(1, 'rgba(232, 190, 120, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 256);
  // A soft gold frame of light around the picture's edge.
  ctx.strokeStyle = 'rgba(232, 208, 163, 0.55)';
  ctx.lineWidth = 6;
  ctx.filter = 'blur(6px)';
  ctx.strokeRect(6, 6, 500, 244);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function GoldScreen({ layout }: { layout: Layout }) {
  const geometry = useMemo(() => {
    const mesh = screenMesh(layout.screen);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(mesh.positions, 3));
    g.setAttribute('uv', new BufferAttribute(mesh.uvs, 2));
    g.setIndex(mesh.indices);
    return g;
  }, [layout.screen]);
  const map = useMemo(() => pictureTexture(), []);
  useLayoutEffect(
    () => () => {
      geometry.dispose();
      map?.dispose();
    },
    [geometry, map],
  );
  const { widthM, heightM, bottomElevationM } = layout.screen;
  const centre: [number, number, number] = [0, bottomElevationM + heightM / 2, 0.6];
  return (
    <>
      {/* Self-lit and brighter than white where it glows, so bloom picks it up. */}
      <mesh geometry={geometry}>
        <meshBasicMaterial map={map} color={new Color(1.9, 1.75, 1.6)} toneMapped />
      </mesh>
      {/* The warm light the picture throws: on the front of the room, and reaching the rows. */}
      <pointLight position={centre} color="#ffb866" intensity={28} distance={30} decay={1.6} />
      <pointLight
        position={[0, bottomElevationM + heightM * 0.3, widthM * 0.6]}
        color="#f0b866"
        intensity={10}
        distance={22}
        decay={1.6}
      />
    </>
  );
}

/**
 * The seats, instanced: one draw call per part. Upholstery is a dark charcoal; the two
 * picked seats are gold and glow softly. Geometry and placement come from the seat viewer
 * (seat-models.ts, seat-instances.ts).
 */
function IntroSeats({
  groups,
  detail,
}: {
  groups: { seatIds: string[]; transforms: SeatTransform[] }[];
  detail: 'high' | 'low';
}) {
  const parts = useMemo(() => seatParts('standard', detail), [detail]);
  const all = useMemo(
    () => groups.flatMap((g) => g.seatIds.map((id, i) => ({ id, t: g.transforms[i]! }))),
    [groups],
  );
  const regular = all.filter((s) => !pickedSeatIds.includes(s.id)).map((s) => s.t);
  const picked = all.filter((s) => pickedSeatIds.includes(s.id)).map((s) => s.t);

  const materials = useMemo(
    () => ({
      fabric: new MeshStandardMaterial({ vertexColors: true, color: '#4a4440', roughness: 0.92 }),
      frame: new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 }),
      gold: new MeshStandardMaterial({
        vertexColors: true,
        color: GOLD,
        emissive: new Color(GOLD),
        emissiveIntensity: 0.45,
        roughness: 0.55,
        metalness: 0.25,
      }),
    }),
    [],
  );
  useLayoutEffect(
    () => () => {
      Object.values(materials).forEach((m) => m.dispose());
      parts.fabric.dispose();
      parts.frame?.dispose();
    },
    [materials, parts],
  );

  return (
    <>
      <Instances geometry={parts.fabric} material={materials.fabric} transforms={regular} />
      {parts.frame && (
        <Instances geometry={parts.frame} material={materials.frame} transforms={regular} />
      )}
      <Instances geometry={parts.fabric} material={materials.gold} transforms={picked} />
      {parts.frame && (
        <Instances geometry={parts.frame} material={materials.frame} transforms={picked} />
      )}
    </>
  );
}

function Instances({
  geometry,
  material,
  transforms,
}: {
  geometry: BufferGeometry;
  material: MeshStandardMaterial;
  transforms: SeatTransform[];
}) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    transforms.forEach((t, i) => {
      dummy.position.set(t.position.x, t.position.y, t.position.z);
      dummy.rotation.set(0, t.rotationY, 0);
      dummy.scale.set(t.scale.x, t.scale.y, t.scale.z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [transforms]);
  return <instancedMesh ref={ref} args={[geometry, material, transforms.length]} />;
}

/** Projects the picture's corners to the page, so the headline can sit on the screen. */
function ScreenTracker({
  layout,
  active,
  onRect,
}: {
  layout: Layout;
  active: boolean;
  onRect: (rect: ScreenRect) => void;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const corners = useMemo(() => {
    const { widthM, heightM, bottomElevationM } = layout.screen;
    return [-1, 1].flatMap((sx) =>
      [0, 1].map((sy) => new Vector3((sx * widthM) / 2, bottomElevationM + sy * heightM, 0)),
    );
  }, [layout.screen]);
  const last = useRef<ScreenRect | null>(null);
  const p = useMemo(() => new Vector3(), []);
  useEffect(() => {
    last.current = null;
  }, [size]);
  useFrame(() => {
    if (!active) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of corners) {
      p.copy(c).project(camera);
      const x = ((p.x + 1) / 2) * size.width;
      const y = ((1 - p.y) / 2) * size.height;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const rect = { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
    const prev = last.current;
    if (
      !prev ||
      Math.abs(prev.left - rect.left) > 1 ||
      Math.abs(prev.top - rect.top) > 1 ||
      Math.abs(prev.width - rect.width) > 1
    ) {
      last.current = rect;
      onRect(rect);
    }
  });
  return null;
}
