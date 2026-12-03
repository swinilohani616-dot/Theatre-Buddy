import { useLayoutEffect, useMemo } from 'react';
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Fixture, WallQuad } from './hall-dressing';
import { ROOM } from './palette';
import type { SceneData } from './scene-data';

const SCREEN_WALL_GAP_M = 0.3;

function colourise(geometry: BufferGeometry, hex: string, scale = 1): BufferGeometry {
  const colour = new Color(hex).multiplyScalar(scale);
  const count = geometry.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  return geometry;
}

function merge(parts: BufferGeometry[]): BufferGeometry | null {
  if (parts.length === 0) return null;
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const merged = mergeGeometries(flat);
  for (const part of new Set([...parts, ...flat])) part.dispose();
  return merged;
}

/** Turns a part built facing +z at the origin to face into the room at its place. */
function place(geometry: BufferGeometry, at: Fixture | WallQuad): BufferGeometry {
  const p = 'centre' in at ? at.centre : at.position;
  return geometry.rotateY(at.rotationY).translate(p.x, p.y, p.z);
}

/**
 * The room (docs/05 §5): walls and ceiling as one box seen from inside (back faces), so
 * from the overview, outside the hall, the near walls and ceiling disappear like a doll's
 * house. The dark walls carry acoustic panels in a steady rhythm; sconces wash light up the
 * walls; step lights glow in every aisle; exit signs mark the doors. Each kind is merged:
 * room, floor, dressing, lamps and light washes are one draw call each.
 */
export function Hall({
  hall,
  dressing,
  washes,
}: {
  hall: SceneData['hall'];
  dressing: SceneData['dressing'] | undefined;
  /** Additive light washes; off on the low quality tier. */
  washes: boolean;
}) {
  const { widthM: w, depthM: d, heightM: h } = hall;
  const room = useMemo(() => {
    // The front wall stands a little behind the screen plane (z = 0) so the two never z-fight.
    const box = new BoxGeometry(w, h, d + SCREEN_WALL_GAP_M).toNonIndexed();
    box.translate(0, h / 2, (d - SCREEN_WALL_GAP_M) / 2);
    const normals = box.getAttribute('normal');
    const colours = new Float32Array(normals.count * 3);
    const wall = new Color(ROOM.wall);
    const ceiling = new Color(ROOM.ceiling);
    const screenWall = new Color(ROOM.screenWall);
    for (let i = 0; i < normals.count; i++) {
      const c = normals.getY(i) !== 0 ? ceiling : normals.getZ(i) < 0 ? screenWall : wall;
      c.toArray(colours, i * 3);
    }
    box.setAttribute('color', new BufferAttribute(colours, 3));
    return box;
  }, [w, h, d]);
  useLayoutEffect(() => () => room.dispose(), [room]);

  const panels = useMemo(
    () =>
      merge(
        (dressing?.panels ?? []).map((panel) =>
          colourise(
            place(new PlaneGeometry(panel.width, panel.height), panel),
            panel.tone ? ROOM.panelA : ROOM.panelB,
          ),
        ),
      ),
    [dressing],
  );
  useLayoutEffect(() => () => panels?.dispose(), [panels]);

  const lamps = useMemo(() => {
    const parts: BufferGeometry[] = [];
    for (const light of dressing?.stepLights ?? []) {
      parts.push(colourise(place(new BoxGeometry(0.16, 0.035, 0.012), light), ROOM.lamp));
    }
    for (const sconce of dressing?.sconces ?? []) {
      parts.push(
        colourise(place(new BoxGeometry(0.34, 0.1, 0.06).translate(0, 0, 0.03), sconce), ROOM.lamp),
      );
    }
    for (const exit of dressing?.exits ?? []) {
      parts.push(
        colourise(place(new BoxGeometry(0.4, 0.16, 0.04).translate(0, 0, 0.02), exit), ROOM.exit),
      );
    }
    return merge(parts);
  }, [dressing]);
  useLayoutEffect(() => () => lamps?.dispose(), [lamps]);

  const glow = useMemo(() => (washes ? glowTexture() : null), [washes]);
  useLayoutEffect(() => () => glow?.dispose(), [glow]);
  const washGeometry = useMemo(() => {
    if (!washes) return null;
    const parts: BufferGeometry[] = [];
    for (const sconce of dressing?.sconces ?? []) {
      // A wash up and down the wall from the sconce.
      const quad = new PlaneGeometry(1.6, 2.6).translate(0, 0.35, 0.05);
      parts.push(colourise(place(quad, sconce), ROOM.lamp, 0.55));
    }
    for (const light of dressing?.stepLights ?? []) {
      // A small pool of light on the tread in front of each step light, and its bloom.
      const tread = (light.floorY ?? 0) - light.position.y + 0.012;
      const pool = new PlaneGeometry(0.9, 0.8).rotateX(-Math.PI / 2).translate(0, tread, -0.35);
      parts.push(colourise(place(pool, light), ROOM.lamp, 0.4));
      parts.push(
        colourise(
          place(new PlaneGeometry(0.5, 0.16).translate(0, 0, 0.004), light),
          ROOM.lamp,
          0.5,
        ),
      );
    }
    return merge(parts);
  }, [dressing, washes]);
  useLayoutEffect(() => () => washGeometry?.dispose(), [washGeometry]);

  return (
    <group>
      <mesh geometry={room} raycast={() => null}>
        <meshStandardMaterial vertexColors side={BackSide} roughness={1} metalness={0} />
      </mesh>
      <mesh position={[0, 0.001, d / 2]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color={ROOM.floor} roughness={1} metalness={0} />
      </mesh>
      {panels && (
        <mesh geometry={panels} raycast={() => null}>
          <meshStandardMaterial vertexColors roughness={1} metalness={0} />
        </mesh>
      )}
      {lamps && (
        <mesh geometry={lamps} raycast={() => null}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      )}
      {washGeometry && glow && (
        <mesh geometry={washGeometry} raycast={() => null} renderOrder={2}>
          <meshBasicMaterial
            vertexColors
            map={glow}
            transparent
            depthWrite={false}
            blending={AdditiveBlending}
            side={DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}

/** A soft radial falloff, white in the middle and black at the edge (for additive washes). */
function glowTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgb(255,255,255)');
  gradient.addColorStop(0.35, 'rgb(110,110,110)');
  gradient.addColorStop(1, 'rgb(0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
