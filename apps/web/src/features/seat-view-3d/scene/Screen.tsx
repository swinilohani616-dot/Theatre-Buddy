import { screenCentre } from '@theatre-buddy/venue-geometry';
import { useLayoutEffect, useMemo, useState } from 'react';
import { BufferAttribute, BufferGeometry, DoubleSide, Object3D } from 'three';
import type { SceneData } from './scene-data';
import { screenMesh } from './screen-geometry';
import { SCENE_COLOURS } from './seat-instances';

/**
 * The picture: a flat quad or a curved band on the same surface the view metrics sample.
 * It is self-lit (unaffected by scene lights) and throws a soft light over the audience.
 */
export function Screen({ screen, columns }: { screen: SceneData['screen']; columns: number }) {
  const geometry = useMemo(() => {
    const mesh = screenMesh(screen, columns);
    const result = new BufferGeometry();
    result.setAttribute('position', new BufferAttribute(mesh.positions, 3));
    result.setAttribute('uv', new BufferAttribute(mesh.uvs, 2));
    result.setIndex(mesh.indices);
    return result;
  }, [screen, columns]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  const centre = screenCentre(screen);
  // The spotlight aims at this object, placed down the hall's centre line.
  const [aim] = useState(() => new Object3D());

  return (
    <group>
      <mesh geometry={geometry} raycast={() => null}>
        <meshBasicMaterial color={SCENE_COLOURS.projector} side={DoubleSide} toneMapped={false} />
      </mesh>
      <primitive object={aim} position={[0, 0, Math.max(10, screen.widthM)]} />
      <spotLight
        position={[centre.x, centre.y, centre.z + 0.3]}
        target={aim}
        angle={1.25}
        penumbra={1}
        intensity={140}
        decay={1.5}
        color={SCENE_COLOURS.projector}
      />
    </group>
  );
}
