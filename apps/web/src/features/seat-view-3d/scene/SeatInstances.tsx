import type { ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Color, Euler, type InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import type { MapSeat } from '../../seat-map/model';
import { seatColour, type SeatInstanceGroup } from './seat-instances';
import { seatGeometry } from './seat-models';

/** A pointer that moved further than this between press and release was dragging, not clicking. */
const CLICK_TOLERANCE_PX = 5;

interface SeatInstancesProps {
  groups: SeatInstanceGroup[];
  seats: ReadonlyMap<string, MapSeat>;
  selected: ReadonlySet<string>;
  onPick: (seatId: string) => void;
}

/** All seats in one draw call per seat model (docs/05 §5). */
export function SeatInstances(props: SeatInstancesProps) {
  return (
    <>
      {props.groups.map((group) => (
        <SeatGroup key={group.kind} group={group} {...props} />
      ))}
    </>
  );
}

function SeatGroup({
  group,
  seats,
  selected,
  onPick,
}: SeatInstancesProps & { group: SeatInstanceGroup }) {
  const mesh = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => seatGeometry(group.kind), [group.kind]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);

  // Transforms change only with the layout.
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    group.transforms.forEach((t, i) => {
      rotation.setFromEuler(new Euler(0, t.rotationY, 0));
      matrix.compose(
        new Vector3(t.position.x, t.position.y, t.position.z),
        rotation,
        new Vector3(t.scale.x, t.scale.y, t.scale.z),
      );
      target.setMatrixAt(i, matrix);
    });
    target.instanceMatrix.needsUpdate = true;
    target.computeBoundingSphere();
  }, [group]);

  // Colours follow live seat states and the selection, like the 2D map.
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const colour = new Color();
    group.seatIds.forEach((id, i) => {
      const seat = seats.get(id);
      colour.set(seatColour(seat?.state ?? 'X', seat?.colorHex ?? '#B9B0C4', selected.has(id)));
      target.setColorAt(i, colour);
    });
    if (target.instanceColor) target.instanceColor.needsUpdate = true;
  }, [group, seats, selected]);

  function onClick(event: ThreeEvent<MouseEvent>) {
    if (event.delta > CLICK_TOLERANCE_PX || event.instanceId === undefined) return;
    event.stopPropagation();
    const id = group.seatIds[event.instanceId];
    if (id) onPick(id);
  }

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, undefined, group.seatIds.length]}
      onClick={onClick}
      onPointerOver={(event) => {
        event.stopPropagation();
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        document.body.style.cursor = '';
      }}
    >
      <meshStandardMaterial roughness={0.85} metalness={0} />
    </instancedMesh>
  );
}
