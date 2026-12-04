import { AdditiveBlending } from 'three';
import { STAGE } from './palette';
import type { SeatTransform } from './seat-instances';

/**
 * Marks the seat being viewed in the overview: a slim bone ring hovering above it with a
 * fine line down to the seat, drawn on top of everything (no depth test) so it stays
 * visible even when the seats around it hide it.
 */
export function ViewedSeatMarker({ transform }: { transform: SeatTransform | null }) {
  if (!transform) return null;
  const { position, scale } = transform;
  const radius = Math.max(0.28, Math.max(scale.x, scale.z) * 0.55);
  return (
    <group position={[position.x, position.y, position.z]}>
      <mesh
        position={[0, 1.75, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={10}
        raycast={() => null}
      >
        <ringGeometry args={[radius * 0.86, radius, 48]} />
        <meshBasicMaterial
          color={STAGE.bone}
          toneMapped={false}
          depthTest={false}
          transparent
          opacity={0.9}
        />
      </mesh>
      <mesh
        position={[0, 1.75, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={10}
        raycast={() => null}
      >
        <circleGeometry args={[radius * 0.86, 48]} />
        <meshBasicMaterial
          color={STAGE.bone}
          toneMapped={false}
          depthTest={false}
          transparent
          opacity={0.12}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, 1.4, 0]} renderOrder={10} raycast={() => null}>
        <cylinderGeometry args={[0.008, 0.008, 0.7, 6]} />
        <meshBasicMaterial
          color={STAGE.bone}
          toneMapped={false}
          depthTest={false}
          transparent
          opacity={0.55}
        />
      </mesh>
    </group>
  );
}
