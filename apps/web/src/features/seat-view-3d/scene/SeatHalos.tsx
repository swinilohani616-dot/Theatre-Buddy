import { useLayoutEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, type InstancedMesh, Matrix4, RingGeometry } from 'three';
import { STAGE } from './palette';
import type { SeatTransform } from './seat-instances';

/**
 * A signal-orange halo on the floor around every seat reserved for you (state M), so your
 * seats stand out from the overview and from the seat next to them. One instanced draw.
 */
export function SeatHalos({ transforms }: { transforms: SeatTransform[] }) {
  const geometry = useMemo(() => new RingGeometry(0.42, 0.6, 32).rotateX(-Math.PI / 2), []);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const matrix = new Matrix4();
    transforms.forEach((t, i) => {
      const size = Math.max(t.scale.x, t.scale.z) * 1.6;
      matrix.makeScale(size, 1, size).setPosition(t.position.x, t.position.y + 0.03, t.position.z);
      target.setMatrixAt(i, matrix);
    });
    target.instanceMatrix.needsUpdate = true;
    target.computeBoundingSphere();
  }, [transforms]);
  if (transforms.length === 0) return null;
  return (
    <instancedMesh
      key={transforms.length}
      ref={mesh}
      args={[geometry, undefined, transforms.length]}
      raycast={() => null}
      renderOrder={5}
    >
      <meshBasicMaterial
        color={STAGE.signal}
        toneMapped={false}
        transparent
        opacity={0.85}
        blending={AdditiveBlending}
        depthWrite={false}
      />
    </instancedMesh>
  );
}
