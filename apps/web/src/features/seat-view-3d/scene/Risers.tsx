import { useLayoutEffect, useMemo } from 'react';
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  PlaneGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Dressing } from './hall-dressing';
import { CARPET_TILE_M } from './Hall';
import { ROOM } from './palette';
import { riserTriangles, type RiserStep } from './riser-steps';
import { carpetTexture, falloffTexture } from './textures';

const NOSING_M = 0.035;
/** Width of the LED strip set into each aisle step's nosing. */
const NOSING_LED_WIDTH_M = 0.5;

/**
 * World-space UVs for the stepped floor so the carpet pattern runs continuously: treads
 * map x/z, riser faces x/y, end caps z/y, all in carpet tiles.
 */
function carpetUvs(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const ny = Math.abs(normal.getY(i));
    const nx = Math.abs(normal.getX(i));
    const [u, v] = ny > 0.5 ? [x, z] : nx > 0.5 ? [z, y] : [x, y];
    uvs[i * 2] = u / CARPET_TILE_M;
    uvs[i * 2 + 1] = v / CARPET_TILE_M;
  }
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
}

function tinted(geometry: BufferGeometry, hex: string, scale = 1): BufferGeometry {
  const colour = new Color(hex).multiplyScalar(scale);
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  const count = flat.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
  flat.setAttribute('color', new BufferAttribute(colours, 3));
  return flat;
}

function merge(parts: BufferGeometry[]): BufferGeometry | null {
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

/**
 * The stadium floor: every row's step merged into one carpeted geometry (one draw call),
 * a nosing strip on each step's front edge so the steps read in the dark, half steps in the
 * aisles where a rise is too tall to climb, warm LED strips set into every aisle nosing and
 * soft pools of their light on the treads, as in a real auditorium.
 */
export function Risers({
  steps,
  dressing,
  washes = true,
  shadows = false,
}: {
  steps: RiserStep[];
  dressing?: Dressing | undefined;
  washes?: boolean;
  shadows?: boolean;
}) {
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
    carpetUvs(result);
    const normals = result.getAttribute('normal');
    const colours = new Float32Array(positions.length);
    const tread = new Color(ROOM.carpet);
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

  // Aisle half steps (carpet a shade lighter, like a runner) with their own nosing.
  const aisle = useMemo(() => {
    const blocks = (dressing?.aisleSteps ?? []).map((s) =>
      tinted(
        new BoxGeometry(s.size.x, s.size.y, s.size.z).translate(s.centre.x, s.centre.y, s.centre.z),
        ROOM.aisleCarpet,
      ),
    );
    const merged = merge(blocks);
    if (merged) carpetUvs(merged);
    return merged;
  }, [dressing]);
  useLayoutEffect(() => () => aisle?.dispose(), [aisle]);

  // LED strips in the nosing of every aisle step (main and half steps).
  const leds = useMemo(() => {
    const parts: BufferGeometry[] = [];
    for (const light of dressing?.stepLights ?? []) {
      if (light.floorY === undefined) continue;
      const top = light.position.y + 0.07;
      parts.push(
        tinted(
          new BoxGeometry(NOSING_LED_WIDTH_M, 0.012, 0.006).translate(
            light.position.x,
            top - 0.014,
            light.position.z - 0.003,
          ),
          '#ffffff',
        ),
      );
    }
    for (const s of dressing?.aisleSteps ?? []) {
      parts.push(
        tinted(
          new BoxGeometry(NOSING_LED_WIDTH_M - 0.06, 0.01, 0.006).translate(
            s.centre.x,
            s.centre.y + s.size.y / 2 - 0.012,
            s.centre.z - s.size.z / 2 - 0.003,
          ),
          '#ffffff',
          0.85,
        ),
      );
    }
    return merge(parts);
  }, [dressing]);
  useLayoutEffect(() => () => leds?.dispose(), [leds]);

  // Pools of warm light on the tread below each aisle step.
  const pools = useMemo(() => {
    if (!washes) return null;
    const parts: BufferGeometry[] = [];
    for (const light of dressing?.stepLights ?? []) {
      if (light.floorY === undefined) continue;
      const half = (dressing?.aisleSteps ?? []).find(
        (s) =>
          Math.abs(s.centre.x - light.position.x) < 0.01 &&
          Math.abs(s.centre.z + s.size.z / 2 - (light.position.z - 0.006)) < 0.02,
      );
      // With a half step the pool lands on its top; otherwise on the tread itself.
      const y = half ? half.centre.y + half.size.y / 2 : light.floorY;
      const z = half ? half.centre.z : light.position.z - 0.3;
      parts.push(
        tinted(
          new PlaneGeometry(0.85, 0.6)
            .rotateX(-Math.PI / 2)
            .translate(light.position.x, y + 0.006, z),
          ROOM.led,
          0.38,
        ),
      );
      if (half) {
        parts.push(
          tinted(
            new PlaneGeometry(0.85, 0.6)
              .rotateX(-Math.PI / 2)
              .translate(
                light.position.x,
                light.floorY + 0.006,
                half.centre.z - half.size.z / 2 - 0.25,
              ),
            ROOM.led,
            0.3,
          ),
        );
      }
    }
    return merge(parts);
  }, [dressing, washes]);
  useLayoutEffect(() => () => pools?.dispose(), [pools]);

  const carpet = useMemo(() => carpetTexture(), []);
  useLayoutEffect(() => () => carpet?.dispose(), [carpet]);
  const falloff = useMemo(() => (washes ? falloffTexture('radial') : null), [washes]);
  useLayoutEffect(() => () => falloff?.dispose(), [falloff]);
  const ledColour = useMemo(() => new Color(ROOM.led).multiplyScalar(2.2), []);

  if (steps.length === 0 && !aisle) return null;
  return (
    <group>
      {steps.length > 0 && (
        <mesh geometry={geometry} raycast={() => null} receiveShadow={shadows}>
          <meshStandardMaterial
            vertexColors
            map={carpet}
            bumpMap={carpet}
            bumpScale={1.5}
            roughness={1}
            metalness={0}
          />
        </mesh>
      )}
      {aisle && (
        <mesh geometry={aisle} raycast={() => null} receiveShadow={shadows} castShadow={shadows}>
          <meshStandardMaterial vertexColors map={carpet} roughness={1} metalness={0} />
        </mesh>
      )}
      {leds && (
        <mesh geometry={leds} raycast={() => null}>
          <meshBasicMaterial vertexColors color={ledColour} toneMapped={false} />
        </mesh>
      )}
      {pools && falloff && (
        <mesh geometry={pools} raycast={() => null} renderOrder={2}>
          <meshBasicMaterial
            vertexColors
            map={falloff}
            transparent
            depthWrite={false}
            blending={AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}
