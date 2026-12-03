import { useLayoutEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry } from 'three';
import { riserTriangles, type RiserStep } from './riser-steps';
import { SCENE_COLOURS } from './seat-instances';

/** Every row's step merged into one geometry: one draw call for the whole stepped floor. */
export function Risers({ steps }: { steps: RiserStep[] }) {
  const geometry = useMemo(() => {
    const result = new BufferGeometry();
    result.setAttribute('position', new BufferAttribute(riserTriangles(steps), 3));
    result.computeVertexNormals(); // non-indexed, so each face keeps a flat normal
    return result;
  }, [steps]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  if (steps.length === 0) return null;
  return (
    <mesh geometry={geometry} raycast={() => null}>
      <meshStandardMaterial color={SCENE_COLOURS.house800} roughness={1} />
    </mesh>
  );
}
