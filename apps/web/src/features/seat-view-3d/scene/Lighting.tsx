import { useFrame, useThree } from '@react-three/fiber';
import type { Vec3 } from '@theatre-buddy/venue-geometry';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type AmbientLight, type HemisphereLight, Object3D, type SpotLight } from 'three';
import { ROOM } from './palette';
import type { SceneData } from './scene-data';

/** House-light levels: up for the overview, down (the film is on) from a seat. */
export const HOUSE_LIGHTS = { overview: 1, seat: 0.45 } as const;

/** At most this many downlights are real spotlights; the rest only glow. */
const LIT_DOWNLIGHTS = 4;

/** Picks up to `count` downlights spread evenly through the list (front to back). */
export function litDownlights(points: Vec3[], count = LIT_DOWNLIGHTS): Vec3[] {
  if (points.length <= count) return points;
  const centre = points.filter(
    (p) => Math.abs(p.x) === Math.min(...points.map((q) => Math.abs(q.x))),
  );
  const pool = centre.length >= count ? centre : points;
  return Array.from(
    { length: count },
    (_, i) => pool[Math.round(((i + 0.5) * pool.length) / count - 0.5)]!,
  );
}

/**
 * House lights (docs/05 §5). A cool, low ambient fill and a soft light from above so the
 * seat shapes read; a few of the recessed downlights throw real pools of warm light on the
 * seating, and one wide key light from the ceiling casts the room's soft shadows. The
 * screen (Screen.tsx) and the LED strips (Hall.tsx) do the rest. The house lights dim as the
 * camera settles into a seat and come back up for the overview, easing over about a second,
 * or switching at once with reduced motion.
 */
export function Lighting({
  mode,
  reducedMotion,
  hall,
  downlights = [],
  rich = false,
  shadowMapSize = 1024,
}: {
  mode: 'seat' | 'overview';
  reducedMotion: boolean;
  hall?: SceneData['hall'];
  downlights?: Vec3[];
  /** Real spotlights and the shadow-casting key light (high quality tier). */
  rich?: boolean;
  shadowMapSize?: number;
}) {
  const ambient = useRef<AmbientLight>(null);
  const hemisphere = useRef<HemisphereLight>(null);
  const spots = useRef<(SpotLight | null)[]>([]);
  const key = useRef<SpotLight>(null);
  const level = useRef<number>(HOUSE_LIGHTS[mode]);
  const invalidate = useThree((state) => state.invalidate);
  const target = HOUSE_LIGHTS[mode];
  const lit = useMemo(() => (rich ? litDownlights(downlights) : []), [rich, downlights]);
  // Spotlights aim at these, straight below each fitting / down the seating.
  const [aims] = useState(() => Array.from({ length: LIT_DOWNLIGHTS }, () => new Object3D()));
  const [keyAim] = useState(() => new Object3D());

  useEffect(() => {
    if (reducedMotion) level.current = target;
    invalidate();
  }, [target, reducedMotion, invalidate]);

  useFrame((_, delta) => {
    const current = level.current;
    if (current !== target) {
      const step = Math.min(1, delta * 2.5);
      const next = current + (target - current) * step;
      level.current = Math.abs(next - target) < 0.005 ? target : next;
      invalidate();
    }
    const l = level.current;
    if (ambient.current) ambient.current.intensity = 0.35 * l;
    if (hemisphere.current) hemisphere.current.intensity = 1.2 * l;
    for (const spot of spots.current) if (spot) spot.intensity = 14 * l;
    if (key.current) key.current.intensity = 26 * l;
  });

  const h = hall?.heightM ?? 8;
  const d = hall?.depthM ?? 15;
  return (
    <>
      <ambientLight ref={ambient} color="#aebccc" intensity={0.35 * HOUSE_LIGHTS[mode]} />
      <hemisphereLight ref={hemisphere} args={['#d9d2c4', '#07080a', 1.2 * HOUSE_LIGHTS[mode]]} />
      {lit.map((point, i) => (
        <group key={`${point.x},${point.z}`}>
          <primitive object={aims[i]!} position={[point.x, 0, point.z + 0.4]} />
          <spotLight
            ref={(light) => {
              spots.current[i] = light;
            }}
            position={[point.x, point.y - 0.05, point.z]}
            target={aims[i]}
            angle={0.62}
            penumbra={0.85}
            decay={2}
            intensity={14 * HOUSE_LIGHTS[mode]}
            color={ROOM.downlight}
          />
        </group>
      ))}
      {rich && hall && (
        <>
          <primitive object={keyAim} position={[0, 0, d * 0.62]} />
          <spotLight
            ref={key}
            position={[0, h - 0.35, Math.max(1.5, d * 0.18)]}
            target={keyAim}
            angle={1.05}
            penumbra={1}
            decay={1.6}
            intensity={26 * HOUSE_LIGHTS[mode]}
            color="#ffe9cf"
            castShadow
            shadow-mapSize-width={shadowMapSize}
            shadow-mapSize-height={shadowMapSize}
            shadow-bias={-0.0004}
            shadow-normalBias={0.03}
            shadow-radius={6}
            shadow-camera-near={0.5}
            shadow-camera-far={Math.hypot(h, d) + 4}
          />
        </>
      )}
    </>
  );
}

/**
 * Nothing in the room moves, so its shadows are drawn once instead of every frame (the
 * camera flights stay smooth). Redrawn whenever `version` changes (seats or audience).
 */
export function StaticShadows({ version }: { version: string }) {
  // The renderer is a mutable Three.js object: read it through get() inside the effect.
  const get = useThree((state) => state.get);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    const { shadowMap } = get().gl;
    shadowMap.autoUpdate = false;
    shadowMap.needsUpdate = true;
    invalidate();
  }, [get, version, invalidate]);
  return null;
}
