import { CameraControls, type CameraControlsImpl } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import type { Layout } from '@theatre-buddy/contracts';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box3, CatmullRomCurve3, type PerspectiveCamera, Vector3 } from 'three';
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
import {
  overviewPoints,
  seatApproachPoints,
  seatDeparturePoints,
  seatHopPoints,
  topDownPose,
} from './flightPath';
import { fitScreenFov, overviewMaxDistance, overviewPose, type OrbitPose } from './seatCamera';
import {
  easeInOutCubic,
  INTRO_HOLD_MS,
  transitionDuration,
  transitionKind,
  type TransitionKind,
} from './transition';

export type ViewMode = 'overview' | 'seat';

interface CameraRigProps {
  mode: ViewMode;
  seatId: string | null;
  /**
   * Validated seat pose; null when the seat can't be viewed (the rig stays in overview).
   * `rotationY` is the seat's own orientation (radians), which shapes the approach path.
   */
  seatPose: { eye: Vec3; target: Vec3; rotationY?: number } | null;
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

interface Flight {
  key: string;
  /** The camera's path, walked at constant speed (arc-length parametrised). */
  path: CatmullRomCurve3;
  /** The point looked at when the flight starts and when it lands. */
  fromTarget: Vector3;
  toTarget: Vector3;
  /** Share of the flight by which the gaze has fully turned to `toTarget`. */
  gazeLead: number;
  duration: number;
  /** A pause before moving (the opening top-down hold). */
  delay: number;
  start: number | null;
}

const vec = (v: Vec3) => new Vector3(v.x, v.y, v.z);

/**
 * Camera modes (docs/05 §6). Overview: orbit with drei CameraControls inside polar,
 * distance and target limits, framed to fit the viewport. Seat view: the camera is pinned
 * at the seat's eye and can only turn (yaw ±70°, pitch −25…+45°).
 *
 * Between them the rig flies the camera itself, cinematically: the viewer opens on an
 * elevated top-down view of the whole hall, holds a beat, then sweeps down behind the
 * chosen seat, rises over its headrest and settles at the seated eye facing the screen
 * (flightPath.ts). The path is a centripetal Catmull–Rom spline walked at constant speed
 * with an ease in and out; the gaze eases from the hall to the screen ahead of the camera,
 * so the horizon stays level and the move reads as one continuous shot. Reduced motion
 * cuts instead. Nothing is allocated per frame.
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
  const topDown = useMemo(() => topDownPose(layout, aspectBucket), [layout, aspectBucket]);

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
  const scratch = useRef({
    point: { x: 0, y: 0, z: 0 },
    position: new Vector3(),
    gaze: new Vector3(),
  });

  // The camera starts at the elevated top-down view (or the overview with reduced motion).
  useLayoutEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    const start = reducedMotion ? overview : topDown;
    camera.position.set(start.position.x, start.position.y, start.position.z);
    camera.lookAt(start.target.x, start.target.y, start.target.z);
    camera.fov = SEAT_FOV_DEG;
    camera.updateProjectionMatrix();
    // Only on mount: later poses are reached by flying.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fly (or cut) to the destination whenever it changes.
  const eyeKey = seatPose ? `${seatPose.eye.x},${seatPose.eye.y},${seatPose.eye.z}` : '';
  const lastEye = useRef<Vec3 | null>(null);
  const lastRotation = useRef(0);
  useEffect(() => {
    const toSeat = effective === 'seat' && seatPose !== null;
    const toPosition = toSeat ? seatPose.eye : overview.position;
    const toTarget = vec(toSeat ? seatPose.target : overview.target);
    const opening = cameraMode.current === null;
    // On first open the camera is at the top-down view, so even the first pose is a flight.
    const kind: TransitionKind = opening
      ? reducedMotion
        ? 'cut'
        : 'flight'
      : transitionKind(cameraMode.current, effective, reducedMotion);
    const { camera } = get();
    const from: Vec3 = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
    const fromMode = cameraMode.current;
    cameraMode.current = effective;
    look.current = { yaw: 0, pitch: base.pitch };

    // Where the camera is looking now, at about the distance of the new target, so the
    // gaze starts exactly where it is.
    const forward = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const fromTarget = camera.position
      .clone()
      .addScaledVector(forward, Math.max(2, camera.position.distanceTo(toTarget)));

    let points: Vec3[];
    let gazeLead = 0.7;
    if (kind === 'cut') {
      points = [from, toPosition];
    } else if (kind === 'hop' && toSeat && lastEye.current) {
      points = seatHopPoints(lastEye.current, seatPose.eye, hall);
      gazeLead = 1;
    } else if (toSeat) {
      points = seatApproachPoints(from, seatPose.eye, seatPose.rotationY ?? 0, hall);
    } else if (fromMode === 'seat' && lastEye.current) {
      points = seatDeparturePoints(lastEye.current, overview.position, lastRotation.current, hall);
      points[0] = from;
      gazeLead = 0.55;
    } else {
      points = overviewPoints(from, overview.position);
    }
    if (toSeat) {
      lastEye.current = seatPose.eye;
      lastRotation.current = seatPose.rotationY ?? 0;
    }
    const path = new CatmullRomCurve3(points.map(vec), false, 'centripetal');
    path.arcLengthDivisions = 160;
    path.updateArcLengths();
    flight.current = {
      key: destination,
      path,
      fromTarget,
      toTarget,
      gazeLead,
      duration: transitionDuration(kind, effective),
      delay: opening && kind === 'flight' ? INTRO_HOLD_MS : 0,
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
      const elapsed = now - current.start - current.delay;
      const { position, gaze } = scratch.current;
      if (elapsed < 0) {
        // The opening hold: stay on the top-down view.
        invalidate();
        return;
      }
      const t = current.duration === 0 ? 1 : Math.min(1, elapsed / current.duration);
      if (t >= 1) position.copy(current.path.points[current.path.points.length - 1]!);
      else current.path.getPointAt(easeInOutCubic(t), position);
      gaze.lerpVectors(
        current.fromTarget,
        current.toTarget,
        easeInOutCubic(Math.min(1, t / current.gazeLead)),
      );
      camera.position.copy(position);
      camera.lookAt(gaze);
      if (t >= 1) {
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
  }, [keyTarget, effective, settledInSeat, base.pitch, invalidate, reducedMotion, onFitScreen]);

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
