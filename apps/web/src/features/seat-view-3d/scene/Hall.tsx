import { BackSide } from 'three';
import type { SceneData } from './scene-data';
import { SCENE_COLOURS } from './seat-instances';

const SCREEN_WALL_GAP_M = 0.3;
/** A shade lighter than house-900 so the walls read in the dark. */
const WALL_COLOUR = '#2B2440';

/**
 * The room: one box seen from inside (back faces), so from the overview, outside the hall,
 * the near walls and ceiling disappear and the audience is visible, like a doll's house.
 * The floor is a separate, slightly lighter plane.
 */
export function Hall({ hall }: { hall: SceneData['hall'] }) {
  const { widthM: w, depthM: d, heightM: h } = hall;
  // The front wall stands a little behind the screen plane (z = 0) so the two never z-fight.
  const behind = SCREEN_WALL_GAP_M;
  return (
    <group>
      <mesh position={[0, h / 2, (d - behind) / 2]} raycast={() => null}>
        <boxGeometry args={[w, h, d + behind]} />
        <meshStandardMaterial color={WALL_COLOUR} side={BackSide} roughness={1} />
      </mesh>
      <mesh position={[0, 0.001, d / 2]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color={SCENE_COLOURS.house800} roughness={1} />
      </mesh>
    </group>
  );
}
