import { useLayoutEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry, Color } from 'three';
import { ROOM } from './palette';
import { riserTriangles, type RiserStep } from './riser-steps';

const NOSING_M = 0.035;

/**
 * Every row's step merged into one geometry: one draw call for the whole stepped floor.
 * Treads are carpet, riser faces a shade lighter, and each step's front edge carries a
 * light nosing strip so the steps read in the dark, as in a real auditorium.
 */
export function Risers({ steps }: { steps: RiserStep[] }) {
  const geometry = useMemo(() => {
    const triangles = riserTriangles(steps);
    const nosing: number[] = [];
    for (const step of steps) {
      const top = step.topY;
      const bottom = top - Math.min(NOSING_M, step.topY - step.bottomY);
      const lift = 0.002; // just proud of the riser face, so the two never z-fight
      for (let k = 0; k < step.profile.length - 1; k++) {
        const p = step.profile[k]!;
        const q = step.profile[k + 1]!;
        nosing.push(
          p.x,
          top,
          p.front - lift,
          q.x,
          top,
          q.front - lift,
          q.x,
          bottom,
          q.front - lift,
          p.x,
          top,
          p.front - lift,
          q.x,
          bottom,
          q.front - lift,
          p.x,
          bottom,
          p.front - lift,
        );
      }
    }
    const positions = new Float32Array(triangles.length + nosing.length);
    positions.set(triangles, 0);
    positions.set(nosing, triangles.length);
    const result = new BufferGeometry();
    result.setAttribute('position', new BufferAttribute(positions, 3));
    result.computeVertexNormals(); // non-indexed, so each face keeps a flat normal
    const normals = result.getAttribute('normal');
    const colours = new Float32Array(positions.length);
    const tread = new Color(ROOM.floor);
    const face = new Color(ROOM.riser);
    const edge = new Color(ROOM.nosing);
    const nosingStart = triangles.length / 3;
    for (let i = 0; i < normals.count; i++) {
      const c = i >= nosingStart ? edge : normals.getY(i) > 0.5 ? tread : face;
      c.toArray(colours, i * 3);
    }
    result.setAttribute('color', new BufferAttribute(colours, 3));
    return result;
  }, [steps]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  if (steps.length === 0) return null;
  return (
    <mesh geometry={geometry} raycast={() => null}>
      <meshStandardMaterial vertexColors roughness={1} metalness={0} />
    </mesh>
  );
}
