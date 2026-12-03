import { CameraControls, type CameraControlsImpl } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import type { Layout } from '@theatre-buddy/contracts';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box3, Matrix4, type PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { keyAction } from '../interaction/keyboard';
import { useLookAround } from '../interaction/useLookAround';
import {
  clampLook,
  headingPitch,
  lookDirection,
  OVERVIEW_LIMITS,
  SEAT_FOV_DEG,
  type Look,
} from './constraints';
import { arcPoint } from './framing';
import { fitScreenFov, overviewMaxDistance, overviewPose, type OrbitPose } from './seatCamera';
import {
  easeInOutCubic,
  transitionDuration,
  transitionKind,
  type TransitionKind,
} from './transition';

export type ViewMode = 'overview' | 'seat';

interface CameraRigProps {
  mode: ViewMode;
  seatId: string | null;
  /** Validated seat pose; null when the seat can't be viewed (the rig stays in overview). */
  seatPose: { eye: Vec3; target: Vec3 } | null;
  /** The layout the overview frames (hall, screen and seats). */
  layout: Pick<Layout, 'hall' | 'screen' | 'seats'>;
  hall: Layout['hall'];
  screen: Layout['screen'];
  resetToken: number;
  fitScreen: boolean;
  reducedMotion: boolean;
  /** The focusable element that receives the keyboard controls. */
  keyTarget: RefObject<HTMLElement | null>;
  onFitScreen?: (on: boolean) => void;
  onTransition: (state: { active: boolean; dim: boolean }) => void;
}

interface Pose {
  position: Vector3;
  quaternion: Quaternion;
}

interface Flight {
  key: string;
  from: Pose;
  to: Pose;
  duration: number;
  /** Metres the path bows upwards at its middle (0 for a straight hop). */
  lift: number;
  start: number | null;
}

const UP = new Vector3(0, 1, 0);
const vec = (v: Vec3) => new Vector3(v.x, v.y, v.z);

/** Camera orientation looking from `eye` at `target` (cameras look down their −z). */
function poseLookingAt(eye: Vec3, target: Vec3): Pose {
  const matrix = new Matrix4().lookAt(vec(eye), vec(target), UP);
  return { position: vec(eye), quaternion: new Quaternion().setFromRotationMatrix(matrix) };
}

/**
 * Camera modes (docs/05 §6). Overview: orbit with drei CameraControls inside polar,
 * distance and target limits, framed to fit the viewport. Seat view: the camera is pinned
 * at the seat's eye and can only turn (yaw ±70°, pitch −25…+45°). Between them the rig
 * flies the camera itself on a gentle arc (eased, orientation by quaternion slerp), 900 ms,
 * or cuts when the user prefers reduced motion. Nothing is allocated per frame.
 */
export function CameraRig({
  mode,
  seatId,
  seatPose,
  layout,
  hall,
  screen,
  resetToken,
  fitScreen,
  reducedMotion,
  keyTarget,
  onFitScreen,
  onTransition,
}: CameraRigProps) {
  // Cameras are mutable Three.js objects: read them through get() inside effects and frames.
  const get = useThree((state) => state.get);
  const invalidate = useThree((state) => state.invalidate);
  const aspect = useThree((state) => state.size.width / Math.max(1, state.size.height));
  // Re-frame only when the shape of the viewport really changes (rotation, full screen).
  const aspectBucket = Math.round(aspect * 10) / 10;
  const overview = useMemo(() => overviewPose(layout, aspectBucket), [layout, aspectBucket]);

  const effective: ViewMode = mode === 'seat' && seatPose ? 'seat' : 'overview';
  const destination = effective === 'seat' ? `seat:${seatId}` : 'overview';
  const [arrived, setArrived] = useState<string | null>(null);
  const flight = useRef<Flight | null>(null);
  const cameraMode = useRef<ViewMode | null>(null);
  const base = seatPose
    ? headingPitch({
        x: seatPose.target.x - seatPose.eye.x,
        y: seatPose.target.y - seatPose.eye.y,
        z: seatPose.target.z - seatPose.eye.z,
      })
    : { heading: 0, pitch: 0 };
  const look = useRef<Look>({ yaw: 0, pitch: base.pitch });
  const settledInSeat = effective === 'seat' && arrived === destination;
  // Scratch objects reused every frame.
  const scratch = useRef({ point: { x: 0, y: 0, z: 0 }, from: { x: 0, y: 0, z: 0 } });

  // The camera starts at the overview pose.
  useLayoutEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    const start = poseLookingAt(overview.position, overview.target);
    camera.position.copy(start.position);
    camera.quaternion.copy(start.quaternion);
    camera.fov = SEAT_FOV_DEG;
    camera.updateProjectionMatrix();
    // Only on mount: later poses are reached by flying.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fly (or cut) to the destination whenever it changes.
  const eyeKey = seatPose ? `${seatPose.eye.x},${seatPose.eye.y},${seatPose.eye.z}` : '';
  useEffect(() => {
    const to =
      effective === 'seat' && seatPose
        ? poseLookingAt(seatPose.eye, seatPose.target)
        : poseLookingAt(overview.position, overview.target);
    // On first open the camera is already at the overview, so the first seat is a flight.
    const kind: TransitionKind =
      cameraMode.current === null
        ? effective === 'seat' && !reducedMotion
          ? 'flight'
          : 'cut'
        : transitionKind(cameraMode.current, effective, reducedMotion);
    const { camera } = get();
    cameraMode.current = effective;
    look.current = { yaw: 0, pitch: base.pitch };
    const distance = camera.position.distanceTo(to.position);
    flight.current = {
      key: destination,
      from: { position: camera.position.clone(), quaternion: camera.quaternion.clone() },
      to,
      duration: transitionDuration(kind),
      lift: kind === 'flight' ? Math.min(4, distance * 0.12) : 0,
      start: null,
    };
    onTransition({ active: kind !== 'cut', dim: kind === 'flight' && effective === 'seat' });
    invalidate();
    // eyeKey stands in for seatPose; overview is derived from the layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, eyeKey]);

  useFrame(({ camera }) => {
    const current = flight.current;
    if (current) {
      const now = performance.now();
      if (current.start === null) {
        current.start = now;
        setArrived(null); // a new flight: orbit controls step aside until it lands
      }
      const t = current.duration === 0 ? 1 : (now - current.start) / current.duration;
      const eased = easeInOutCubic(t);
      const { point, from } = scratch.current;
      from.x = current.from.position.x;
      from.y = current.from.position.y;
      from.z = current.from.position.z;
      arcPoint(from, current.to.position, eased, current.lift, point);
      camera.position.set(point.x, point.y, point.z);
      camera.quaternion.slerpQuaternions(current.from.quaternion, current.to.quaternion, eased);
      if (t >= 1) {
        camera.position.copy(current.to.position);
        camera.quaternion.copy(current.to.quaternion);
        flight.current = null;
        setArrived(current.key);
        onTransition({ active: false, dim: false });
      }
      invalidate();
      return;
    }
    if (settledInSeat && seatPose) {
      // Pinned at the eye: only the direction changes.
      const { point } = scratch.current;
      lookDirection(base.heading + look.current.yaw, look.current.pitch, point);
      camera.position.set(seatPose.eye.x, seatPose.eye.y, seatPose.eye.z);
      camera.lookAt(seatPose.eye.x + point.x, seatPose.eye.y + point.y, seatPose.eye.z + point.z);
    }
  });

  useLookAround({
    enabled: settledInSeat,
    look,
    basePitch: base.pitch,
    onChange: invalidate,
  });

  // Fixed 50° for honest comparison; "Fit screen" widens it to show the whole picture.
  useEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    camera.fov =
      fitScreen && effective === 'seat' && seatPose
        ? fitScreenFov(seatPose.eye, seatPose.target, screen, aspect)
        : SEAT_FOV_DEG;
    camera.updateProjectionMatrix();
    if (fitScreen) look.current = { yaw: 0, pitch: base.pitch };
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitScreen, effective, eyeKey, aspect, get, invalidate, screen]);

  const controls = useRef<CameraControlsImpl>(null);
  const firstReset = useRef(resetToken);
  useEffect(() => {
    if (resetToken === firstReset.current) return;
    firstReset.current = resetToken;
    if (effective === 'seat') {
      look.current = { yaw: 0, pitch: base.pitch };
      invalidate();
    } else {
      const { position: p, target: t } = overview;
      void controls.current?.setLookAt(p.x, p.y, p.z, t.x, t.y, t.z, !reducedMotion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

  // Keyboard: arrows look around (seat) or orbit (overview); + and − zoom or fit the screen.
  useEffect(() => {
    const element = keyTarget.current;
    if (!element) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const action = keyAction(event.key, effective);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation(); // arrows here turn the camera instead of changing seat
      if (action.kind === 'look') {
        if (!settledInSeat) return;
        look.current = clampLook(
          { yaw: look.current.yaw + action.yaw, pitch: look.current.pitch + action.pitch },
          base.pitch,
        );
        invalidate();
      } else if (action.kind === 'orbit') {
        void controls.current?.rotate(action.azimuth, action.polar, !reducedMotion);
      } else if (action.kind === 'zoom') {
        const step = action.direction * 3;
        void controls.current?.dolly(step, !reducedMotion);
      } else if (action.kind === 'fit') {
        onFitScreen?.(action.on);
      }
    };
    element.addEventListener('keydown', onKey);
    return () => element.removeEventListener('keydown', onKey);
  }, [
    keyTarget,
    effective,
    settledInSeat,
    base.pitch,
    invalidate,
    reducedMotion,
    onFitScreen,
  ]);

  const orbiting = effective === 'overview' && arrived === 'overview';
  return orbiting ? (
    <OverviewControls
      controlsRef={controls}
      overview={overview}
      hall={hall}
      reducedMotion={reducedMotion}
    />
  ) : null;
}

/** Orbit around the hall with limits; mounted only while the overview is at rest. */
function OverviewControls({
  controlsRef,
  overview,
  hall,
  reducedMotion,
}: {
  controlsRef: RefObject<CameraControlsImpl | null>;
  overview: OrbitPose;
  hall: Layout['hall'];
  reducedMotion: boolean;
}) {
  const camera = useThree((state) => state.camera);
  const touched = useRef(false);
  const framed = useRef(overview);
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    // Keep the orbit target inside the hall.
    controls.setBoundary(
      new Box3(
        new Vector3(-hall.widthM / 2, 0, 0),
        new Vector3(hall.widthM / 2, hall.heightM, hall.depthM),
      ),
    );
    const onStart = () => {
      touched.current = true;
    };
    controls.addEventListener('controlstart', onStart);
    return () => controls.removeEventListener('controlstart', onStart);
  }, [controlsRef, hall]);

  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const { target: t, position: p } = overview;
    const reframe = framed.current !== overview && !touched.current;
    framed.current = overview;
    // On arrival keep where the flight landed; when the viewport changes shape and the
    // user hasn't moved the camera, re-frame the whole hall.
    const from = reframe ? p : camera.position;
    void controls.setLookAt(from.x, from.y, from.z, t.x, t.y, t.z, reframe && !reducedMotion);
  }, [controlsRef, overview, camera, reducedMotion]);

  return (
    <CameraControls
      ref={controlsRef}
      minPolarAngle={OVERVIEW_LIMITS.minPolar}
      maxPolarAngle={OVERVIEW_LIMITS.maxPolar}
      minDistance={OVERVIEW_LIMITS.minDistance}
      maxDistance={overviewMaxDistance(overview)}
      smoothTime={reducedMotion ? 0 : 0.25}
      draggingSmoothTime={reducedMotion ? 0 : 0.1}
    />
  );
}
