import { SCENE_COLOURS, type SeatTransform } from './seat-instances';

/**
 * An amber halo around the seat being viewed, drawn on top of everything (no depth test)
 * so it stays visible from the overview even when the seats around it hide its floor.
 */
export function ViewedSeatMarker({ transform }: { transform: SeatTransform | null }) {
  if (!transform) return null;
  const { position, scale } = transform;
  const radius = Math.max(scale.x, scale.z) * 1.05;
  return (
    <mesh
      position={[position.x, position.y + 0.5, position.z]}
      rotation={[-Math.PI / 2, 0, 0]}
      renderOrder={10}
      raycast={() => null}
    >
      <ringGeometry args={[radius * 0.78, radius, 40]} />
      <meshBasicMaterial
        color={SCENE_COLOURS.aisle}
        toneMapped={false}
        depthTest={false}
        transparent
        opacity={0.95}
      />
    </mesh>
  );
}
