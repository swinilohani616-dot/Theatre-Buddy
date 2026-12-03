import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { AmbientLight, HemisphereLight } from 'three';

/** House-light levels: half up for the overview, down (the film is on) from a seat. */
export const HOUSE_LIGHTS = { overview: 1, seat: 0.14 } as const;

/**
 * House lights (docs/05 §5): a warm, low ambient fill and a faint light from above so the
 * seat shapes read; the screen (Screen.tsx) is the main light source. The house lights
 * dim as the camera settles into a seat and come back up for the overview, easing over
 * about a second, or switching at once with reduced motion.
 */
export function Lighting({ mode, reducedMotion }: { mode: 'seat' | 'overview'; reducedMotion: boolean }) {
  const ambient = useRef<AmbientLight>(null);
  const hemisphere = useRef<HemisphereLight>(null);
  const level = useRef<number>(HOUSE_LIGHTS[mode]);
  const invalidate = useThree((state) => state.invalidate);
  const target = HOUSE_LIGHTS[mode];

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
    if (ambient.current) ambient.current.intensity = 1.0 * level.current;
    if (hemisphere.current) hemisphere.current.intensity = 1.6 * level.current;
  });

  return (
    <>
      <ambientLight ref={ambient} color="#d8cfc0" intensity={1.0 * level.current} />
      <hemisphereLight
        ref={hemisphere}
        args={['#efe4cf', '#0d0d0d', 1.6 * level.current]}
      />
    </>
  );
}
