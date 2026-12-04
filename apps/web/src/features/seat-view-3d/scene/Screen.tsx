import { useThree } from '@react-three/fiber';
import { screenCentre, screenPoint } from '@theatre-buddy/venue-geometry';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Object3D,
  PlaneGeometry,
  type RectAreaLight,
  SRGBColorSpace,
  Texture,
} from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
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
import { edgeGlowTexture } from './textures';

let areaLightsReady = false;
/** Rect area lights need their lookup tables registered once per page. */
function initAreaLights() {
  if (areaLightsReady) return;
  areaLightsReady = true;
  RectAreaLightUniformsLib.init();
}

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
  /** Area light and edge halo (high quality tier). */
  rich?: boolean;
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
 * curved band, framed by black velvet masking with a soft glowing edge, above a low stage.
 * It shows the film's poster when there is one (see poster-screen.ts), graded towards the
 * hall's teal-emerald atmosphere; otherwise a cinematic placeholder with the film's title.
 * The picture is self-lit and lights the room: a rect area light the size of the picture
 * washes the walls, floor and front rows in its colour, and a soft spotlight reaches the
 * back rows.
 */
export function Screen({ screen, hall, columns, poster, textureWidth, rich = true }: ScreenProps) {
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

  // The soft glow just outside the picture's edge (bloom adds to it on the high tier).
  const halo = useMemo(() => {
    if (!rich) return null;
    const grow = 1 / (1 - 2 * 0.16); // the texture's inner rectangle is 68% of it
    const width = screen.widthM * grow;
    const height = screen.heightM * grow;
    return bandGeometry(
      {
        ...screen,
        widthM: width,
        heightM: height,
        bottomElevationM: screen.bottomElevationM - (height - screen.heightM) / 2,
      },
      columns,
      -0.012,
    );
  }, [screen, columns, rich]);
  useLayoutEffect(() => () => halo?.dispose(), [halo]);
  const aspect = screen.widthM / screen.heightM;
  const haloTexture = useMemo(() => (rich ? edgeGlowTexture(aspect) : null), [rich, aspect]);
  useLayoutEffect(() => () => haloTexture?.dispose(), [haloTexture]);

  const { texture, tint } = usePicture(poster, aspect, textureWidth, invalidate);

  const curtains = useMemo(() => curtainGeometry(screen, hall), [screen, hall]);
  useLayoutEffect(() => () => curtains.dispose(), [curtains]);

  const centre = screenCentre(screen);
  const ledgeHeight = Math.min(0.6, screen.bottomElevationM - 0.4);
  const ledgeDepth = 1.1;
  // The spotlight aims at this object, placed down the hall's centre line.
  const [aim] = useState(() => new Object3D());

  // Rect area light: the picture as a light source, facing down the hall.
  if (rich) initAreaLights();
  const area = useRef<RectAreaLight>(null);
  useLayoutEffect(() => {
    area.current?.lookAt(centre.x, centre.y - 0.6, centre.z + 10);
  }, [centre.x, centre.y, centre.z]);
  const brightness = useMemo(() => new Color(1.18, 1.18, 1.18), []);
  const haloColour = useMemo(() => tint.clone().multiplyScalar(0.32), [tint]);

  return (
    <group>
      <mesh geometry={picture} raycast={() => null}>
        <meshBasicMaterial
          key={texture.uuid}
          map={texture}
          color={brightness}
          side={DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <mesh geometry={masking} raycast={() => null}>
        <meshBasicMaterial color={ROOM.masking} side={DoubleSide} />
      </mesh>
      {halo && haloTexture && (
        <mesh geometry={halo} raycast={() => null} renderOrder={1}>
          <meshBasicMaterial
            map={haloTexture}
            color={haloColour}
            transparent
            depthWrite={false}
            blending={AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      )}
      <mesh geometry={curtains} raycast={() => null}>
        <meshStandardMaterial
          color={ROOM.curtain}
          roughness={0.92}
          metalness={0}
          side={DoubleSide}
        />
      </mesh>
      {ledgeHeight > 0.15 && (
        <mesh
          position={[0, ledgeHeight / 2, (ledgeDepth - 0.3) / 2]}
          raycast={() => null}
          renderOrder={0}
          receiveShadow
        >
          <boxGeometry args={[hall.widthM - 0.02, ledgeHeight, ledgeDepth + 0.3]} />
          <meshStandardMaterial color={ROOM.riser} roughness={0.9} metalness={0} />
        </mesh>
      )}
      <primitive object={aim} position={[0, 0, Math.max(10, screen.widthM)]} />
      <spotLight
        position={[centre.x, centre.y, centre.z + 0.3]}
        target={aim}
        angle={1.2}
        penumbra={1}
        intensity={rich ? 34 : 70}
        decay={1.5}
        color={tint}
      />
      {rich && (
        <rectAreaLight
          ref={area}
          position={[centre.x, centre.y, centre.z + 0.05]}
          width={screen.widthM}
          height={screen.heightM}
          intensity={2.2}
          color={tint}
        />
      )}
    </group>
  );
}

/**
 * What the screen shows (the poster, or the placeholder until it loads or when there is
 * none) and the colour of the light the screen throws.
 */
function usePicture(
  poster: ScreenPoster | null,
  aspect: number,
  textureWidth: number,
  invalidate: () => void,
): { texture: Texture; tint: Color } {
  const url = usablePosterUrl(poster?.url);
  const title = poster?.title ?? '';
  const [state, setState] = useState<{
    url: string | null;
    status: PosterStatus;
    texture: Texture | null;
    tint: Color;
  }>({ url: null, status: 'idle', texture: null, tint: new Color(ROOM.screenLight) });

  const placeholder = useMemo(
    () => placeholderPicture(title, aspect, Math.min(textureWidth, 1536)),
    [title, aspect, textureWidth],
  );
  useLayoutEffect(() => () => placeholder.texture.dispose(), [placeholder]);
  // The title font may arrive after the first draw: redraw once it has.
  useEffect(() => {
    let cancelled = false;
    void loadTitleFont(Math.round(placeholder.height * 0.14)).then(() => {
      if (cancelled) return;
      placeholder.redraw();
      invalidate();
    });
    return () => {
      cancelled = true;
    };
  }, [placeholder, invalidate]);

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
    : { texture: placeholder.texture, tint: placeholder.tint };
}

const TITLE_FAMILY = '"Archivo Variable", "Arial Narrow", sans-serif';

function loadTitleFont(size: number): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  return Promise.race([
    document.fonts.load(`800 ${size}px ${TITLE_FAMILY}`),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]).catch(() => undefined);
}

/**
 * The placeholder picture: a deep teal-to-emerald grade with a glowing horizon, soft light
 * rays and drifting haze, the film's title in condensed capitals and a "now showing"
 * line, like the title card before a feature. Drawn into a canvas; `redraw` repaints it
 * (once the title font has loaded).
 */
function placeholderPicture(
  title: string,
  aspect: number,
  width: number,
): { texture: Texture; tint: Color; height: number; redraw: () => void } {
  const height = Math.max(64, Math.round(width / aspect));
  const tint = new Color(ROOM.screenLight);
  if (typeof document === 'undefined') {
    return { texture: new Texture(), tint, height, redraw: () => {} };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const draw = () => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#02100f');
    sky.addColorStop(0.45, '#0a3a35');
    sky.addColorStop(0.62, '#11594b');
    sky.addColorStop(0.68, '#0b3d33');
    sky.addColorStop(1, '#020a09');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // The glowing horizon.
    const horizon = ctx.createRadialGradient(
      width / 2,
      height * 0.64,
      0,
      width / 2,
      height * 0.64,
      width * 0.55,
    );
    horizon.addColorStop(0, 'rgba(120, 240, 200, 0.55)');
    horizon.addColorStop(0.25, 'rgba(40, 170, 140, 0.28)');
    horizon.addColorStop(1, 'rgba(0, 40, 35, 0)');
    ctx.fillStyle = horizon;
    ctx.fillRect(0, 0, width, height);

    // Soft rays from above the horizon.
    ctx.globalCompositeOperation = 'lighter';
    const rays = 9;
    for (let i = 0; i < rays; i++) {
      const spread = (i - (rays - 1) / 2) / rays;
      const ray = ctx.createLinearGradient(width / 2, height * 0.62, width / 2, 0);
      ray.addColorStop(0, 'rgba(110, 230, 200, 0.10)');
      ray.addColorStop(1, 'rgba(110, 230, 200, 0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(width / 2, height * 0.64);
      ctx.lineTo(width / 2 + spread * width * 1.6 - width * 0.025, 0);
      ctx.lineTo(width / 2 + spread * width * 1.6 + width * 0.025, 0);
      ctx.closePath();
      ctx.fill();
    }
    // Haze: faint specks of light.
    let seed = 17;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 160; i++) {
      const r = rand() * height * 0.004 + 0.5;
      ctx.fillStyle = `rgba(170, 255, 230, ${0.05 + rand() * 0.12})`;
      ctx.beginPath();
      ctx.arc(rand() * width, rand() * height * 0.9, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // Vignette.
    const vignette = ctx.createRadialGradient(
      width / 2,
      height / 2,
      height * 0.3,
      width / 2,
      height / 2,
      width * 0.62,
    );
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);

    // Title card.
    const text = (title || 'Feature presentation').toUpperCase();
    const size = Math.round(height * 0.14);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 condensed ${size}px ${TITLE_FAMILY}`;
    const lines = wrapTitle(text, width * 0.8, (t) => ctx.measureText(t).width, 2);
    const lineHeight = size * 1.02;
    const top = height * 0.42 - ((lines.length - 1) * lineHeight) / 2;
    ctx.shadowColor = 'rgba(90, 230, 195, 0.65)';
    ctx.shadowBlur = size * 0.45;
    ctx.fillStyle = '#E9FFF8';
    lines.forEach((line, i) => ctx.fillText(line, width / 2, top + i * lineHeight));
    ctx.shadowBlur = 0;
    const caption = Math.max(10, Math.round(height * 0.032));
    ctx.font = `600 ${caption}px ${TITLE_FAMILY}`;
    ctx.fillStyle = 'rgba(200, 255, 238, 0.72)';
    const spaced = 'N O W   S H O W I N G';
    ctx.fillText(spaced, width / 2, top - lineHeight * 0.85);
    ctx.fillStyle = 'rgba(160, 240, 215, 0.45)';
    ctx.fillRect(
      width / 2 - width * 0.06,
      top + (lines.length - 0.35) * lineHeight,
      width * 0.12,
      Math.max(1, height * 0.003),
    );
    texture.needsUpdate = true;
  };
  draw();
  return { texture, tint, height, redraw: draw };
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
    // Grade the backdrop towards the hall's teal-emerald atmosphere.
    const grade = ctx.createLinearGradient(0, 0, 0, height);
    grade.addColorStop(0, 'rgba(2, 18, 17, 0.72)');
    grade.addColorStop(0.6, 'rgba(6, 48, 42, 0.55)');
    grade.addColorStop(1, 'rgba(2, 14, 13, 0.78)');
    ctx.fillStyle = grade;
    ctx.fillRect(0, 0, width, height);
    const p = layout.poster;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = height * 0.04;
    ctx.drawImage(image, p.x, p.y, p.width, p.height);
    ctx.shadowBlur = 0;
    if (layout.title && title) {
      const t = layout.title;
      const family = TITLE_FAMILY;
      await loadTitleFont(t.size);
      ctx.font = `800 condensed ${t.size}px ${family}`;
      ctx.shadowColor = 'rgba(90, 230, 195, 0.5)';
      ctx.shadowBlur = t.size * 0.35;
      ctx.fillStyle = '#E9FFF8';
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
    ).lerp(new Color(ROOM.screenLight), 0.55);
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
