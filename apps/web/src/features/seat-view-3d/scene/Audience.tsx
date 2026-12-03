import { useLayoutEffect, useMemo, useRef } from 'react';
import { Euler, type InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { ROOM } from './palette';
import type { SceneData } from './scene-data';
import { silhouetteGeometry, SILHOUETTE_EYE_M } from './seat-models';

/**
 * Seated audience silhouettes, one instanced draw call (docs/05 §6 "Show audience"): a
 * low-poly head, neck, shoulders and torso in every seat other people have taken, facing
 * the screen, scaled to the seat's eye height so a recliner's occupant sits lower. Their
 * heads are where the obstruction measure puts them, so what you see in front of you is
 * what the "could be hidden" number counts.
 */
export function Audience({
  people,
  seatIds,
  segments,
}: {
  people: SceneData['people'];
  seatIds: readonly string[];
  segments: number;
}) {
  const visible = useMemo(() => {
    const wanted = new Set(seatIds);
    return people.filter((person) => wanted.has(person.seatId));
  }, [people, seatIds]);
  const geometry = useMemo(() => silhouetteGeometry(segments), [segments]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const euler = new Euler();
    const position = new Vector3();
    const scale = new Vector3();
    visible.forEach((person, i) => {
      rotation.setFromEuler(euler.set(0, person.rotationY, 0));
      const s = person.eyeHeight / SILHOUETTE_EYE_M;
      matrix.compose(
        position.set(person.floor.x, person.floor.y, person.floor.z),
        rotation,
        scale.set(1, s, 1),
      );
      target.setMatrixAt(i, matrix);
    });
    target.instanceMatrix.needsUpdate = true;
    target.computeBoundingSphere();
  }, [visible, geometry]);
  if (visible.length === 0) return null;
  return (
    <instancedMesh
      key={visible.length}
      ref={mesh}
      args={[geometry, undefined, visible.length]}
      raycast={() => null}
    >
      <meshStandardMaterial color={ROOM.silhouette} roughness={1} metalness={0} />
    </instancedMesh>
  );
}
