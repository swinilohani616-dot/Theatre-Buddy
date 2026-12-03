import type { ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  CanvasTexture,
  Color,
  Euler,
  InstancedBufferAttribute,
  type InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { MapSeat } from '../../seat-map/model';
import { seatColour, seatGlow, STAGE, TONE_HEX, type SeatTone } from './palette';
import type { SeatInstanceGroup, SeatModelKind } from './seat-instances';
import { seatGeometry, type SeatDetail } from './seat-models';

/** A pointer that moved further than this between press and release was dragging, not clicking. */
const CLICK_TOLERANCE_PX = 5;

interface SeatInstancesProps {
  groups: SeatInstanceGroup[];
  seats: ReadonlyMap<string, MapSeat>;
  selected: ReadonlySet<string>;
  tones: ReadonlyMap<string, SeatTone>;
  detail: SeatDetail;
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

/**
 * Upholstery: matte fabric (high roughness, no metal) tinted per instance. Seats that are
 * yours glow: a per-instance `glow` attribute adds the seat's own colour as emitted light,
 * patched into the standard material so it stays a single draw call.
 */
function seatMaterial(kind: SeatModelKind): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: kind === 'recliner' ? 0.72 : 0.92,
    metalness: 0,
  });
  if (kind === 'wheelchair') {
    material.map = wheelchairTexture();
    material.roughness = 1;
  }
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float glow;\nvarying float vGlow;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;',
      );
  };
  material.customProgramCacheKey = () => `seat-glow-${kind}`;
  return material;
}

/** Floor marking of a wheelchair space: a bordered bay with the access symbol, in bone. */
function wheelchairTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#5a5852';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 7;
  ctx.strokeRect(6, 6, size - 12, size - 12);
  // The access symbol, simplified: head, back and seat, wheel.
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(60, 32, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(58, 46);
  ctx.lineTo(58, 72);
  ctx.lineTo(82, 72);
  ctx.lineTo(90, 92);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(58, 80, 20, Math.PI * 0.6, Math.PI * 2.1);
  ctx.stroke();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function SeatGroup({
  group,
  seats,
  selected,
  tones,
  detail,
  onPick,
}: SeatInstancesProps & { group: SeatInstanceGroup }) {
  const mesh = useRef<InstancedMesh>(null);
  const count = group.seatIds.length;
  const geometry = useMemo(() => {
    const result = seatGeometry(group.kind, detail);
    // Per-instance glow strength (0 = none), read by the patched material.
    result.setAttribute('glow', new InstancedBufferAttribute(new Float32Array(count), 1));
    return result;
  }, [group.kind, detail, count]);
  const material = useMemo(() => seatMaterial(group.kind), [group.kind]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  useLayoutEffect(
    () => () => {
      material.map?.dispose();
      material.dispose();
    },
    [material],
  );

  // Transforms change only with the layout.
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const euler = new Euler();
    const position = new Vector3();
    const scale = new Vector3();
    group.transforms.forEach((t, i) => {
      rotation.setFromEuler(euler.set(0, t.rotationY, 0));
      matrix.compose(
        position.set(t.position.x, t.position.y, t.position.z),
        rotation,
        scale.set(t.scale.x, t.scale.y, t.scale.z),
      );
      target.setMatrixAt(i, matrix);
    });
    target.instanceMatrix.needsUpdate = true;
    target.computeBoundingSphere();
  }, [group, geometry]);

  // Colours follow live seat states and the selection, like the 2D map.
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const glow = target.geometry.getAttribute('glow') as InstancedBufferAttribute;
    const colour = new Color();
    group.seatIds.forEach((id, i) => {
      const seat = seats.get(id);
      const tone = TONE_HEX[(seat && tones.get(seat.categoryId)) ?? 'regular'];
      const isSelected = selected.has(id);
      colour.set(seatColour(seat?.state ?? 'X', tone ?? STAGE.neutral, isSelected));
      target.setColorAt(i, colour);
      glow.setX(i, seatGlow(seat?.state ?? 'X', isSelected));
    });
    if (target.instanceColor) target.instanceColor.needsUpdate = true;
    glow.needsUpdate = true;
  }, [group, seats, selected, tones, geometry]);

  function onClick(event: ThreeEvent<MouseEvent>) {
    if (event.delta > CLICK_TOLERANCE_PX || event.instanceId === undefined) return;
    event.stopPropagation();
    const id = group.seatIds[event.instanceId];
    if (id) onPick(id);
  }

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, group.seatIds.length]}
      onClick={onClick}
      onPointerOver={(event) => {
        event.stopPropagation();
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        document.body.style.cursor = '';
      }}
    />
  );
}
