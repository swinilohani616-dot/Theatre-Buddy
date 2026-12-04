import type { ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  CanvasTexture,
  Color,
  MeshPhysicalMaterial,
  Euler,
  InstancedBufferAttribute,
  type InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from 'three';
import type { MapSeat } from '../../seat-map/model';
import { seatColour, seatGlow, STAGE, TONE_HEX, type SeatTone } from './palette';
import type { SeatInstanceGroup, SeatModelKind } from './seat-instances';
import { seatParts, type SeatDetail } from './seat-models';
import { weaveTexture } from './textures';

/** A pointer that moved further than this between press and release was dragging, not clicking. */
const CLICK_TOLERANCE_PX = 5;

interface SeatInstancesProps {
  groups: SeatInstanceGroup[];
  seats: ReadonlyMap<string, MapSeat>;
  selected: ReadonlySet<string>;
  tones: ReadonlyMap<string, SeatTone>;
  detail: SeatDetail;
  /** Seats cast and receive shadows (high quality tier). */
  shadows?: boolean;
  onPick: (seatId: string) => void;
}

/**
 * All seats, two draw calls per seat model (docs/05 §5): the upholstery, tinted per
 * instance by the seat's state, and the frame (armrests, standards, back shell, trim).
 */
export function SeatInstances(props: SeatInstancesProps) {
  const weave = useMemo(() => {
    const texture = props.detail === 'high' ? weaveTexture() : null;
    texture?.repeat.set(9, 9); // UVs are in metres: a thread every few millimetres
    return texture;
  }, [props.detail]);
  useLayoutEffect(() => () => weave?.dispose(), [weave]);
  return (
    <>
      {props.groups.map((group) => (
        <SeatGroup key={group.kind} group={group} weave={weave} {...props} />
      ))}
    </>
  );
}

/**
 * Upholstery: matte woven fabric tinted per instance; on the high tier a physical material
 * with sheen, so it catches light at grazing angles like velvet. Seats that are yours glow:
 * a per-instance `glow` attribute adds the seat's own colour as emitted light, patched into
 * the material so it stays a single draw call.
 */
function fabricMaterial(
  kind: SeatModelKind,
  detail: SeatDetail,
  weave: Texture | null,
): MeshStandardMaterial {
  const material =
    detail === 'high' && kind !== 'wheelchair'
      ? new MeshPhysicalMaterial({
          vertexColors: true,
          roughness: 0.88,
          metalness: 0,
          sheen: 1,
          sheenRoughness: 0.55,
          sheenColor: new Color('#5d636e'),
        })
      : new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  if (weave && kind !== 'wheelchair') {
    material.bumpMap = weave;
    material.bumpScale = 0.6;
  }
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
  material.customProgramCacheKey = () => `seat-glow-${kind}-${detail}`;
  return material;
}

/** Armrest leather, standards and shells: dark satin with a soft sheen of reflections. */
function frameMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.25,
    envMapIntensity: 1.2,
  });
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
  shadows = false,
  weave,
  onPick,
}: SeatInstancesProps & { group: SeatInstanceGroup; weave: Texture | null }) {
  const fabricMesh = useRef<InstancedMesh>(null);
  const frameMesh = useRef<InstancedMesh>(null);
  const count = group.seatIds.length;
  const parts = useMemo(() => {
    const result = seatParts(group.kind, detail);
    // Per-instance glow strength (0 = none), read by the patched material.
    result.fabric.setAttribute('glow', new InstancedBufferAttribute(new Float32Array(count), 1));
    return result;
  }, [group.kind, detail, count]);
  const fabric = useMemo(
    () => fabricMaterial(group.kind, detail, weave),
    [group.kind, detail, weave],
  );
  const frame = useMemo(() => frameMaterial(), []);
  useLayoutEffect(
    () => () => {
      parts.fabric.dispose();
      parts.frame?.dispose();
    },
    [parts],
  );
  useLayoutEffect(
    () => () => {
      fabric.map?.dispose();
      fabric.dispose();
    },
    [fabric],
  );
  useLayoutEffect(() => () => frame.dispose(), [frame]);

  // Transforms change only with the layout; both parts share them.
  useLayoutEffect(() => {
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const euler = new Euler();
    const position = new Vector3();
    const scale = new Vector3();
    for (const target of [fabricMesh.current, frameMesh.current]) {
      if (!target) continue;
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
    }
  }, [group, parts]);

  // Colours follow live seat states and the selection, like the 2D map.
  useLayoutEffect(() => {
    const target = fabricMesh.current;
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
  }, [group, seats, selected, tones, parts]);

  function onClick(event: ThreeEvent<MouseEvent>) {
    if (event.delta > CLICK_TOLERANCE_PX || event.instanceId === undefined) return;
    event.stopPropagation();
    const id = group.seatIds[event.instanceId];
    if (id) onPick(id);
  }
  const pointer = {
    onClick,
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      document.body.style.cursor = '';
    },
  };

  return (
    <>
      <instancedMesh
        ref={fabricMesh}
        args={[parts.fabric, fabric, count]}
        castShadow={shadows}
        receiveShadow={shadows}
        {...pointer}
      />
      {parts.frame && (
        <instancedMesh
          ref={frameMesh}
          args={[parts.frame, frame, count]}
          castShadow={shadows}
          receiveShadow={shadows}
          {...pointer}
        />
      )}
    </>
  );
}
