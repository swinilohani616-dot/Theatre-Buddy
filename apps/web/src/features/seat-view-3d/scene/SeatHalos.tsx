import { useLayoutEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, type InstancedMesh, Matrix4, PlaneGeometry, Vector3 } from 'three';
import { SEAT_3D } from './palette';
import type { SeatTransform } from './seat-instances';
import { falloffTexture } from './textures';

/**
 * Accent light for the seats that are yours (selected, or reserved for you): a soft pool of
 * electric blue on the floor under and around each seat, as if a small fitting under the
 * seat lit the carpet. Additive, so it reads as light rather than paint; one instanced draw
 * call for all of them.
 */
export function SeatHalos({ transforms }: { transforms: SeatTransform[] }) {
  const geometry = useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  const texture = useMemo(() => falloffTexture('radial'), []);
  useLayoutEffect(() => () => texture?.dispose(), [texture]);
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const matrix = new Matrix4();
    const scale = new Vector3();
    transforms.forEach((t, i) => {
      const size = Math.max(t.scale.x, t.scale.z) * 2.1;
      matrix
        .makeRotationY(t.rotationY)
        .scale(scale.set(size * 1.1, 1, size))
        .setPosition(t.position.x, t.position.y + 0.012, t.position.z);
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
        color={SEAT_3D.selected}
        map={texture}
        toneMapped={false}
        transparent
        opacity={0.75}
        blending={AdditiveBlending}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-2}
      />
    </instancedMesh>
  );
}
