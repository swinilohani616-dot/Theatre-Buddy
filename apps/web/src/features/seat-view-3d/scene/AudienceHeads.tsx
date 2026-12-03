import { HEAD_RADIUS_M } from '@theatre-buddy/venue-geometry';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { type InstancedMesh, Matrix4, SphereGeometry } from 'three';
import type { SceneData } from './scene-data';
import { SCENE_COLOURS } from './seat-instances';

/**
 * Optional preview of a full house: one head per seat, the same spheres the obstruction
 * metric casts rays against (docs/05 §7). The viewer's own head is left out.
 */
export function AudienceHeads({
  heads,
  excludeSeatId,
  segments,
}: {
  heads: SceneData['heads'];
  excludeSeatId: string | null;
  segments: number;
}) {
  const visible = useMemo(
    () => heads.filter((head) => head.seatId !== excludeSeatId),
    [heads, excludeSeatId],
  );
  const geometry = useMemo(
    () => new SphereGeometry(HEAD_RADIUS_M, segments, Math.max(4, segments - 2)),
    [segments],
  );
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const matrix = new Matrix4();
    visible.forEach((head, i) => {
      target.setMatrixAt(i, matrix.makeTranslation(head.centre.x, head.centre.y, head.centre.z));
    });
    target.instanceMatrix.needsUpdate = true;
    target.computeBoundingSphere();
  }, [visible]);
  if (visible.length === 0) return null;
  return (
    <instancedMesh
      key={visible.length}
      ref={mesh}
      args={[geometry, undefined, visible.length]}
      raycast={() => null}
    >
      <meshStandardMaterial color={SCENE_COLOURS.house500} roughness={1} />
    </instancedMesh>
  );
}
