import { useThree } from '@react-three/fiber';
import { screenCentre, screenPoint } from '@theatre-buddy/venue-geometry';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { ROOM } from './palette';
import {
  posterLayout,
  screenPicture,
  usablePosterUrl,
  wrapTitle,
  type PosterStatus,
} from './poster-screen';
import type { SceneData } from './scene-data';
import { screenMesh } from './screen-geometry';

export interface ScreenPoster {
  url: string | null | undefined;
  title: string | undefined;
}

interface ScreenProps {
  screen: SceneData['screen'];
  hall: SceneData['hall'];
  columns: number;
  poster: ScreenPoster | null;
  /** Width of the picture texture in pixels (by quality tier). */
  textureWidth: number;
}

function bandGeometry(screen: SceneData['screen'], columns: number, zOffset = 0): BufferGeometry {
  const mesh = screenMesh(screen, columns);
  const result = new BufferGeometry();
  result.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  result.setAttribute('uv', new BufferAttribute(mesh.uvs, 2));
  result.setIndex(mesh.indices);
  if (zOffset) result.translate(0, 0, zOffset);
  return result;
}

/**
 * The picture (docs/05 §5) on the same surface the view metrics sample, a flat quad or a
 * curved band, framed by black masking and side curtains above a low stage. It shows the
 * film's poster when there is one (see poster-screen.ts), otherwise the warm glow of a lit
 * screen. It is self-lit and throws a soft light over the audience, tinted by what it shows.
 */
export function Screen({ screen, hall, columns, poster, textureWidth }: ScreenProps) {
  const invalidate = useThree((state) => state.invalidate);
  const picture = useMemo(() => bandGeometry(screen, columns), [screen, columns]);
  useLayoutEffect(() => () => picture.dispose(), [picture]);

  const masking = useMemo(
    () =>
      bandGeometry(
        {
          ...screen,
          widthM: screen.widthM + 0.9,
          heightM: screen.heightM + 0.7,
          bottomElevationM: screen.bottomElevationM - 0.35,
        },
        columns,
        -0.03,
      ),
    [screen, columns],
  );
  useLayoutEffect(() => () => masking.dispose(), [masking]);

  const aspect = screen.widthM / screen.heightM;
  const { texture, tint } = usePicture(poster, aspect, textureWidth, invalidate);

  const curtains = useMemo(() => curtainGeometry(screen, hall), [screen, hall]);
  useLayoutEffect(() => () => curtains.dispose(), [curtains]);

  const centre = screenCentre(screen);
  const ledgeHeight = Math.min(0.6, screen.bottomElevationM - 0.4);
  const ledgeDepth = 1.1;
  // The spotlight aims at this object, placed down the hall's centre line.
  const [aim] = useState(() => new Object3D());

  return (
    <group>
      <mesh geometry={picture} raycast={() => null}>
        <meshBasicMaterial
          key={texture ? texture.uuid : 'glow'}
          map={texture}
          color={texture ? '#ffffff' : ROOM.glow}
          side={DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <mesh geometry={masking} raycast={() => null}>
        <meshBasicMaterial color={ROOM.masking} side={DoubleSide} />
      </mesh>
      <mesh geometry={curtains} raycast={() => null}>
        <meshStandardMaterial color={ROOM.curtain} roughness={1} metalness={0} side={DoubleSide} />
      </mesh>
      {ledgeHeight > 0.15 && (
        <mesh
          position={[0, ledgeHeight / 2, (ledgeDepth - 0.3) / 2]}
          raycast={() => null}
          renderOrder={0}
        >
          <boxGeometry args={[hall.widthM - 0.02, ledgeHeight, ledgeDepth + 0.3]} />
          <meshStandardMaterial color={ROOM.riser} roughness={1} metalness={0} />
        </mesh>
      )}
      <primitive object={aim} position={[0, 0, Math.max(10, screen.widthM)]} />
      <spotLight
        position={[centre.x, centre.y, centre.z + 0.3]}
        target={aim}
        angle={1.25}
        penumbra={1}
        intensity={texture ? 70 : 90}
        decay={1.5}
        color={tint}
      />
    </group>
  );
}

/** The poster texture (or null for the glow) and the colour of the light the screen throws. */
function usePicture(
  poster: ScreenPoster | null,
  aspect: number,
  textureWidth: number,
  invalidate: () => void,
): { texture: Texture | null; tint: Color } {
  const url = usablePosterUrl(poster?.url);
  const title = poster?.title ?? '';
  const [state, setState] = useState<{
    url: string | null;
    status: PosterStatus;
    texture: Texture | null;
    tint: Color;
  }>({ url: null, status: 'idle', texture: null, tint: new Color(ROOM.glow) });

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let made: Texture | null = null;
    const image = new Image();
    image.crossOrigin = 'anonymous'; // TMDB sends CORS headers; without them the load fails
    image.decoding = 'async';
    image.onload = () => {
      void drawPoster(image, title, aspect, textureWidth).then((result) => {
        if (cancelled) return;
        if (!result) {
          setState((s) => ({ ...s, url, status: 'failed' }));
          return;
        }
        made = result.texture;
        setState({ url, status: 'loaded', texture: result.texture, tint: result.tint });
        invalidate();
      });
    };
    image.onerror = () => {
      if (!cancelled) setState((s) => ({ ...s, url, status: 'failed' }));
    };
    image.src = url;
    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
      made?.dispose();
    };
  }, [url, title, aspect, textureWidth, invalidate]);

  // Until this URL has loaded (or failed), the state belongs to an earlier one: still loading.
  const showing = screenPicture(url, state.url === url ? state.status : 'loading');
  return showing === 'poster' && state.texture
    ? { texture: state.texture, tint: state.tint }
    : { texture: null, tint: new Color(ROOM.glow) };
}

async function drawPoster(
  image: HTMLImageElement,
  title: string,
  aspect: number,
  width: number,
): Promise<{ texture: Texture; tint: Color } | null> {
  const height = Math.round(width / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const layout = posterLayout(width, height, image.naturalWidth, image.naturalHeight);
  try {
    // Blurred backdrop without ctx.filter (not in every browser): draw tiny, scale up.
    const small = document.createElement('canvas');
    small.width = 24;
    small.height = Math.max(1, Math.round((24 * image.naturalHeight) / image.naturalWidth));
    const sctx = small.getContext('2d');
    if (!sctx) return null;
    sctx.drawImage(image, 0, 0, small.width, small.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const b = layout.backdrop;
    ctx.drawImage(small, b.x, b.y, b.width, b.height);
    ctx.fillStyle = 'rgba(8,8,8,0.55)';
    ctx.fillRect(0, 0, width, height);
    const p = layout.poster;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = height * 0.04;
    ctx.drawImage(image, p.x, p.y, p.width, p.height);
    ctx.shadowBlur = 0;
    if (layout.title && title) {
      const t = layout.title;
      const family = '"Archivo Variable", "Arial Narrow", sans-serif';
      await Promise.race([
        document.fonts?.load(`800 ${t.size}px ${family}`),
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]).catch(() => undefined);
      ctx.font = `800 condensed ${t.size}px ${family}`;
      ctx.fillStyle = '#EEEDE8';
      ctx.textBaseline = 'middle';
      const lines = wrapTitle(title, t.maxWidth, (text) => ctx.measureText(text).width);
      const lineHeight = t.size * 1.05;
      lines.forEach((line, i) => {
        ctx.fillText(line, t.x, t.y + (i - (lines.length - 1) / 2) * lineHeight);
      });
    }
    // Average colour of the poster, for the light the screen throws on the audience.
    const pixel = sctx.getImageData(0, 0, small.width, small.height).data;
    let r = 0;
    let g = 0;
    let bl = 0;
    for (let i = 0; i < pixel.length; i += 4) {
      r += pixel[i]!;
      g += pixel[i + 1]!;
      bl += pixel[i + 2]!;
    }
    const n = pixel.length / 4;
    const tint = new Color(
      `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(bl / n)})`,
    ).lerp(new Color(ROOM.glow), 0.55);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return { texture, tint };
  } catch {
    // A tainted canvas (no CORS) throws on getImageData: fall back to the glow.
    return null;
  }
}

/** Velvet curtains either side of the masking, with folds, from the floor to above the picture. */
function curtainGeometry(screen: SceneData['screen'], hall: SceneData['hall']): BufferGeometry {
  const edge = screenPoint(screen, 0.5, 0);
  const top = Math.min(hall.heightM - 0.2, screen.bottomElevationM + screen.heightM + 1.2);
  const inner = edge.x + 0.45;
  const outer = Math.min(hall.widthM / 2 - 0.05, inner + 1.8);
  const parts: BufferGeometry[] = [];
  if (outer - inner > 0.3) {
    for (const side of [-1, 1]) {
      const folds = 9;
      const plane = new PlaneGeometry(outer - inner, top, folds * 2, 1);
      const position = plane.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        const column = Math.round(((position.getX(i) / (outer - inner) + 0.5) * folds * 2) % 2);
        position.setZ(i, column ? 0.07 : -0.07);
      }
      plane.translate((side * (inner + outer)) / 2, top / 2, Math.max(0.12, edge.z - 0.05));
      parts.push(plane);
    }
  }
  const merged = new BufferGeometry();
  if (parts.length === 0) return merged;
  const positions: number[] = [];
  for (const part of parts) {
    const flat = part.toNonIndexed();
    positions.push(...(flat.getAttribute('position').array as Float32Array));
    flat.dispose();
    part.dispose();
  }
  merged.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  merged.computeVertexNormals();
  return merged;
}
