import { SCENE_COLOURS } from './seat-instances';

/**
 * House lights down: a dim violet ambient fill (the dark house), plus faint light from
 * above so seat shapes read. The screen adds its own soft light (Screen.tsx).
 */
export function Lighting() {
  return (
    <>
      <ambientLight color="#8f86a8" intensity={1.1} />
      <hemisphereLight args={[SCENE_COLOURS.projector, SCENE_COLOURS.house950, 0.6]} />
    </>
  );
}
