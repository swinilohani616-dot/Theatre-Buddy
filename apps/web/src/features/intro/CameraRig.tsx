import { useFrame, useThree } from '@react-three/fiber';
import type { Layout } from '@theatre-buddy/contracts';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import { useEffect, useMemo, useRef } from 'react';
import { CatmullRomCurve3, Vector3, type PerspectiveCamera } from 'three';
import { SEAT_FOV_DEG } from '../seat-view-3d/camera/constraints';
import { seatApproachPoints, topDownPose } from '../seat-view-3d/camera/flightPath';
import { easeInOutCubic } from '../seat-view-3d/camera/transition';
import { INTRO_3D } from './intro-config';

/** `top`: the top-down hold that lines up with the 2D card. `fly`: into the seat. `seat`: seated, breathing. `push`: into the screen. */
export type RigMode = 'top' | 'fly' | 'seat' | 'push';

const v = (p: Vec3) => new Vector3(p.x, p.y, p.z);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The intro's scripted camera. It reuses the seat viewer's camera maths: the same top-down
 * pose (screen at the top of the frame, like the 2D card) and the same approach path into a
 * seat (seat-view-3d/camera/flightPath.ts), walked at constant speed on a centripetal
 * Catmull–Rom spline with a cubic ease. The look target glides from the hall's centre to
 * the screen as the camera comes down.
 */
export function CameraRig({
  layout,
  eye,
  target,
  rotationY,
  seatFov,
  mode,
  reducedMotion,
  flightMs,
  pushMs,
  onArrive,
}: {
  layout: Layout;
  eye: Vec3;
  target: Vec3;
  rotationY: number;
  /** Vertical FOV at the seat (wider on portrait screens, so the picture fits). */
  seatFov: number;
  mode: RigMode;
  reducedMotion: boolean;
  flightMs: number;
  pushMs: number;
  onArrive: () => void;
}) {
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const aspect = size.width / Math.max(1, size.height);

  const top = useMemo(() => topDownPose(layout, aspect), [layout, aspect]);
  const path = useMemo(
    () =>
      new CatmullRomCurve3(
        seatApproachPoints(top.position, eye, rotationY, layout.hall).map(v),
        false,
        'centripetal',
      ),
    [top, eye, rotationY, layout.hall],
  );
  const eyeV = useMemo(() => v(eye), [eye]);
  const targetV = useMemo(() => v(target), [target]);
  const topTarget = useMemo(() => v(top.target), [top]);

  const started = useRef<{ mode: RigMode; at: number } | null>(null);
  const arrived = useRef(false);
  // Scratch vectors, reused every frame (no allocations in the render loop).
  const scratch = useRef({ look: new Vector3(), toward: new Vector3() });

  // A static render (reduced motion) draws once per change.
  useEffect(() => invalidate(), [mode, aspect, invalidate]);

  useFrame((state) => {
    const camera = state.camera as PerspectiveCamera;
    const { look, toward } = scratch.current;
    const now = state.clock.elapsedTime * 1000;
    if (started.current?.mode !== mode) started.current = { mode, at: now };
    const t = (ms: number) => Math.min(1, (now - started.current!.at) / Math.max(1, ms));
    let fov = SEAT_FOV_DEG;

    if (mode === 'top') {
      camera.position.copy(v(top.position));
      look.copy(topTarget);
    } else if (mode === 'fly' && !reducedMotion) {
      const e = easeInOutCubic(t(flightMs));
      path.getPointAt(e, camera.position);
      look.lerpVectors(topTarget, targetV, smoothstep(0.15, 0.85, e));
      fov = SEAT_FOV_DEG + (seatFov - SEAT_FOV_DEG) * smoothstep(0.5, 1, e);
      if (e >= 1 && !arrived.current) {
        arrived.current = true;
        onArrive();
      }
    } else if (mode === 'push') {
      // Into the picture: accelerate towards the screen while the page fades to black.
      const e = t(pushMs) ** 2;
      camera.position.lerpVectors(eyeV, toward.copy(targetV).lerp(eyeV, 0.12), e);
      look.copy(targetV);
      fov = seatFov - 6 * e;
    } else {
      // Seated: a barely-there idle drift, like breathing.
      camera.position.copy(eyeV);
      look.copy(targetV);
      fov = seatFov;
      if (!reducedMotion) {
        const s = state.clock.elapsedTime * INTRO_3D.breathe.speed;
        const a = INTRO_3D.breathe.amplitudeM;
        camera.position.x += Math.sin(s) * a;
        camera.position.y += Math.sin(s * 1.3 + 1) * a * 0.6;
        look.x += Math.sin(s * 0.7) * a * 6;
        look.y += Math.sin(s * 0.9 + 2) * a * 3;
      }
      if (!arrived.current) {
        arrived.current = true;
        onArrive();
      }
    }

    camera.lookAt(look);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });

  return null;
}
