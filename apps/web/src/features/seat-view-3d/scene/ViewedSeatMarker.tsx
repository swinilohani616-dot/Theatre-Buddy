import { STAGE } from './palette';
import type { SeatTransform } from './seat-instances';

/**
 * A bone ring floating over the seat being viewed, drawn on top of everything (no depth
 * test) so it stays visible from the overview even when the seats around it hide its floor.
 */
export function ViewedSeatMarker({ transform }: { transform: SeatTransform | null }) {
  if (!transform) return null;
  const { position, scale } = transform;
  const radius = Math.max(scale.x, scale.z) * 1.1;
  return (
    <group position={[position.x, position.y, position.z]}>
      <mesh
        position={[0, 1.6, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={10}
        raycast={() => null}
      >
        <ringGeometry args={[radius * 0.7, radius, 40]} />
        <meshBasicMaterial color={STAGE.bone} toneMapped={false} depthTest={false} transparent />
      </mesh>
      <mesh position={[0, 1.2, 0]} renderOrder={10} raycast={() => null}>
        <cylinderGeometry args={[0.025, 0.025, 0.8, 6]} />
        <meshBasicMaterial
          color={STAGE.bone}
          toneMapped={false}
          depthTest={false}
          transparent
          opacity={0.7}
        />
      </mesh>
    </group>
  );
}
