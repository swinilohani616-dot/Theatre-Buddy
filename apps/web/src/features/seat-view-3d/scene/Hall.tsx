import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  type Group,
  PlaneGeometry,
  RingGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Fixture, LedStrip, WallQuad } from './hall-dressing';
import { ROOM } from './palette';
import type { SceneData } from './scene-data';
import { acousticTexture, carpetTexture, falloffTexture } from './textures';

const SCREEN_WALL_GAP_M = 0.3;
/** Acoustic panels stand this far proud of the wall. */
const PANEL_DEPTH_M = 0.05;
/** Carpet pattern repeats every this many metres. */
export const CARPET_TILE_M = 1.6;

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
function place(geometry: BufferGeometry, at: Fixture | WallQuad | LedStrip): BufferGeometry {
  const p = 'centre' in at ? at.centre : at.position;
  return geometry.rotateY(at.rotationY).translate(p.x, p.y, p.z);
}

/** Which surface a wall fixture is on, so it can hide when the camera is behind that wall. */
type Wall = 'left' | 'right' | 'back';
function wallOf(at: { rotationY: number; centre?: { x: number }; position?: { x: number } }): Wall {
  if (Math.abs(Math.abs(at.rotationY) - Math.PI) < 1e-3) return 'back';
  const x = at.centre?.x ?? at.position?.x ?? 0;
  return x < 0 ? 'left' : 'right';
}

/** Scales a geometry's UVs so a tiling texture repeats every `tile` metres. */
function metricUvs(geometry: BufferGeometry, width: number, height: number, tile: number) {
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, (uv.getX(i) * width) / tile, (uv.getY(i) * height) / tile);
  uv.needsUpdate = true;
  return geometry;
}

interface HallProps {
  hall: SceneData['hall'];
  dressing: SceneData['dressing'] | undefined;
  /** Additive light washes and fine detail; off on the low quality tier. */
  washes: boolean;
  /** Surfaces receive shadows (high tier). */
  shadows?: boolean;
}

/**
 * The room (docs/05 §5), a modern luxury auditorium: dark charcoal walls lined with
 * fabric-wrapped acoustic panels, warm-white LED strips in the reveals between them washing
 * light across the panels, a cove light under the ceiling, a dark acoustic ceiling with
 * baffles and recessed downlights over the aisles, carpet, a projection window in the back
 * wall and exit signs at the doors.
 *
 * The shell is one box seen from inside (back faces), so from the overview, outside the
 * hall, the near walls and ceiling disappear like a doll's house; each wall's fixtures hide
 * with it whenever the camera is on the far side of that wall. Every kind of part is merged
 * into one geometry per wall, so the whole room is a handful of draw calls.
 */
export function Hall({ hall, dressing, washes, shadows = false }: HallProps) {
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

  const carpet = useMemo(() => carpetTexture(), []);
  useLayoutEffect(() => () => carpet?.dispose(), [carpet]);
  const fabric = useMemo(() => acousticTexture(), []);
  useLayoutEffect(() => () => fabric?.dispose(), [fabric]);
  const floor = useMemo(() => metricUvs(new PlaneGeometry(w, d), w, d, CARPET_TILE_M), [w, d]);
  useLayoutEffect(() => () => floor.dispose(), [floor]);

  // Per wall: acoustic panels, LED strips and their washes, exit signs.
  const walls = useMemo(() => {
    const byWall = (wall: Wall) => {
      const panels = (dressing?.panels ?? []).filter((p) => wallOf(p) === wall);
      const strips = (dressing?.strips ?? []).filter((s) => wallOf(s) === wall);
      const exits = (dressing?.exits ?? []).filter((e) => wallOf(e) === wall);
      const panelGeometry = merge(
        panels.map((panel) =>
          colourise(
            place(
              new BoxGeometry(panel.width, panel.height, PANEL_DEPTH_M).translate(
                0,
                0,
                PANEL_DEPTH_M / 2,
              ),
              panel,
            ),
            panel.tone ? ROOM.panelA : ROOM.panelB,
          ),
        ),
      );
      // Strips are emissive bars set into the reveal; each has a dark channel behind it.
      const ledGeometry = merge(
        strips.map((strip) =>
          colourise(
            place(
              new BoxGeometry(0.028, strip.height, 0.02).translate(0, 0, PANEL_DEPTH_M + 0.004),
              strip,
            ),
            '#ffffff',
          ),
        ),
      );
      const exitGeometry = merge(
        exits.map((exit) =>
          colourise(
            place(new BoxGeometry(0.4, 0.16, 0.04).translate(0, 0, 0.03), exit),
            ROOM.exit,
            1.4,
          ),
        ),
      );
      const channelGeometry = merge(
        strips.map((strip) =>
          colourise(
            place(new BoxGeometry(0.07, strip.height + 0.06, 0.03).translate(0, 0, 0.015), strip),
            ROOM.reveal,
          ),
        ),
      );
      const washGeometry = washes
        ? merge(
            strips.map((strip) =>
              colourise(
                place(
                  new PlaneGeometry(2.2, strip.height * 1.2).translate(0, 0, PANEL_DEPTH_M + 0.006),
                  strip,
                ),
                ROOM.led,
                0.8,
              ),
            ),
          )
        : null;
      return { panelGeometry, ledGeometry, exitGeometry, channelGeometry, washGeometry };
    };
    return { left: byWall('left'), right: byWall('right'), back: byWall('back') };
  }, [dressing, washes]);
  useLayoutEffect(
    () => () => {
      for (const wall of Object.values(walls)) {
        for (const geometry of Object.values(wall)) geometry?.dispose();
      }
    },
    [walls],
  );

  // Ceiling: baffles across the hall, a cove light along each side, recessed downlights.
  const ceiling = useMemo(() => {
    const baffles: BufferGeometry[] = [];
    const baffleDepth = 0.32;
    for (let z = 1.2; z < d - 0.4; z += 0.9) {
      baffles.push(
        colourise(
          new BoxGeometry(w - 0.6, baffleDepth, 0.07).translate(0, h - baffleDepth / 2, z),
          ROOM.baffle,
        ),
      );
    }
    const coves: BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      coves.push(
        colourise(
          new BoxGeometry(0.03, 0.02, d - 0.6).translate(side * (w / 2 - 0.16), h - 0.36, d / 2),
          '#ffffff',
        ),
      );
    }
    const lamps: BufferGeometry[] = [];
    const trims: BufferGeometry[] = [];
    for (const point of dressing?.downlights ?? []) {
      lamps.push(
        colourise(
          new CircleGeometry(0.06, 20)
            .rotateX(Math.PI / 2)
            .translate(point.x, point.y - 0.012, point.z),
          '#ffffff',
        ),
      );
      trims.push(
        colourise(
          new CylinderGeometry(0.1, 0.1, 0.012, 20, 1, true).translate(
            point.x,
            point.y - 0.006,
            point.z,
          ),
          ROOM.nosing,
        ),
        colourise(
          new RingGeometry(0.06, 0.1, 20)
            .rotateX(Math.PI / 2)
            .translate(point.x, point.y - 0.013, point.z),
          ROOM.metal,
          0.4,
        ),
      );
    }
    const covesWash = washes
      ? merge(
          [-1, 1].map((side) =>
            colourise(
              new PlaneGeometry(d - 0.6, 1.6)
                .rotateY((-side * Math.PI) / 2)
                .translate(side * (w / 2 - 0.03), h - 1.0, d / 2),
              ROOM.led,
              0.32,
            ),
          ),
        )
      : null;
    return {
      baffles: merge(baffles),
      lamps: merge([...lamps, ...coves]),
      trims: merge(trims),
      covesWash,
    };
  }, [w, h, d, dressing, washes]);
  useLayoutEffect(
    () => () => {
      for (const geometry of Object.values(ceiling)) geometry?.dispose();
    },
    [ceiling],
  );

  // Projection window high in the back wall.
  const projector = useMemo(() => {
    const y = h - 1.1;
    const glass = colourise(
      new PlaneGeometry(0.9, 0.45).rotateY(Math.PI).translate(0, y, d - 0.01),
      ROOM.screenLight,
      2.4,
    );
    return { glass, y };
  }, [h, d]);
  useLayoutEffect(() => () => projector.glass.dispose(), [projector]);

  const stripFalloff = useMemo(() => (washes ? falloffTexture('strip') : null), [washes]);
  useLayoutEffect(() => () => stripFalloff?.dispose(), [stripFalloff]);

  // Hide each wall's fixtures (and the ceiling's) when the camera is outside that wall.
  const groups = useRef<Record<Wall | 'ceiling', Group | null>>({
    left: null,
    right: null,
    back: null,
    ceiling: null,
  });
  useFrame(({ camera }) => {
    const { x, y, z } = camera.position;
    const g = groups.current;
    if (g.left) g.left.visible = x > -w / 2;
    if (g.right) g.right.visible = x < w / 2;
    if (g.back) g.back.visible = z < d;
    if (g.ceiling) g.ceiling.visible = y < h - 0.05;
  });

  const led = useMemo(() => new Color(ROOM.led).multiplyScalar(2.6), []);
  const downlight = useMemo(() => new Color(ROOM.downlight).multiplyScalar(3.2), []);

  return (
    <group>
      <mesh geometry={room} raycast={() => null} receiveShadow={shadows}>
        <meshStandardMaterial vertexColors side={BackSide} roughness={0.95} metalness={0} />
      </mesh>
      <mesh
        geometry={floor}
        position={[0, 0.001, d / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={() => null}
        receiveShadow={shadows}
      >
        <meshStandardMaterial
          color={ROOM.carpet}
          map={carpet}
          bumpMap={carpet}
          bumpScale={1.5}
          roughness={1}
          metalness={0}
        />
      </mesh>

      {(['left', 'right', 'back'] as const).map((wall) => {
        const parts = walls[wall];
        return (
          <group
            key={wall}
            ref={(group) => {
              groups.current[wall] = group;
            }}
          >
            {parts.panelGeometry && (
              <mesh geometry={parts.panelGeometry} raycast={() => null} receiveShadow={shadows}>
                <meshStandardMaterial
                  vertexColors
                  map={fabric}
                  bumpMap={fabric}
                  bumpScale={0.8}
                  roughness={0.97}
                  metalness={0}
                />
              </mesh>
            )}
            {parts.channelGeometry && (
              <mesh geometry={parts.channelGeometry} raycast={() => null}>
                <meshStandardMaterial vertexColors roughness={0.6} metalness={0.3} />
              </mesh>
            )}
            {parts.ledGeometry && (
              <mesh geometry={parts.ledGeometry} raycast={() => null}>
                <meshBasicMaterial vertexColors color={led} toneMapped={false} />
              </mesh>
            )}
            {parts.exitGeometry && (
              <mesh geometry={parts.exitGeometry} raycast={() => null}>
                <meshBasicMaterial vertexColors toneMapped={false} />
              </mesh>
            )}
            {parts.washGeometry && stripFalloff && (
              <mesh geometry={parts.washGeometry} raycast={() => null} renderOrder={2}>
                <meshBasicMaterial
                  vertexColors
                  map={stripFalloff}
                  transparent
                  depthWrite={false}
                  blending={AdditiveBlending}
                  toneMapped={false}
                />
              </mesh>
            )}
            {wall === 'back' && (
              <mesh geometry={projector.glass} raycast={() => null}>
                <meshBasicMaterial vertexColors toneMapped={false} />
              </mesh>
            )}
          </group>
        );
      })}

      <group
        ref={(group) => {
          groups.current.ceiling = group;
        }}
      >
        {ceiling.baffles && (
          <mesh geometry={ceiling.baffles} raycast={() => null}>
            <meshStandardMaterial vertexColors roughness={0.95} metalness={0} />
          </mesh>
        )}
        {ceiling.trims && (
          <mesh geometry={ceiling.trims} raycast={() => null}>
            <meshStandardMaterial vertexColors roughness={0.5} metalness={0.4} side={DoubleSide} />
          </mesh>
        )}
        {ceiling.lamps && (
          <mesh geometry={ceiling.lamps} raycast={() => null}>
            <meshBasicMaterial vertexColors color={downlight} toneMapped={false} />
          </mesh>
        )}
        {ceiling.covesWash && stripFalloff && (
          <mesh geometry={ceiling.covesWash} raycast={() => null} renderOrder={2}>
            <meshBasicMaterial
              vertexColors
              map={stripFalloff}
              transparent
              depthWrite={false}
              blending={AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
        )}
      </group>
    </group>
  );
}
