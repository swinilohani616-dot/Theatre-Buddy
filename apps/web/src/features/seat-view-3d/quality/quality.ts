/**
 * WebGL support and a simple quality tier (docs/05 §10). Probing creates a throwaway
 * context once, reads the renderer name where the browser exposes it, and releases it.
 */

export interface WebGLProbe {
  supported: boolean;
  renderer: string | null;
}

let cached: WebGLProbe | null = null;

export function probeWebGL(): WebGLProbe {
  if (cached) return cached;
  cached = { supported: false, renderer: null };
  try {
    const canvas = document.createElement('canvas');
    const gl: WebGLRenderingContext | WebGL2RenderingContext | null =
      canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (gl) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer: unknown = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
      cached = { supported: true, renderer: typeof renderer === 'string' ? renderer : null };
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    // Some browsers throw instead of returning null when WebGL is blocked.
  }
  return cached;
}

/** Tests can force a fresh probe. */
export function resetWebGLProbeForTests(): void {
  cached = null;
}

export type QualityTier = 'low' | 'high';

/** Software renderers and very old mobile GPUs. */
const SLOW_RENDERER = /swiftshader|llvmpipe|softpipe|software|mali-4|adreno \(tm\) [23]\d\d/i;

export function qualityTier(input: {
  renderer: string | null;
  cores: number | undefined;
  memoryGb: number | undefined;
}): QualityTier {
  if (input.renderer && SLOW_RENDERER.test(input.renderer)) return 'low';
  if ((input.cores ?? 8) <= 2) return 'low';
  if ((input.memoryGb ?? 8) <= 2) return 'low';
  return 'high';
}

export interface QualitySettings {
  /** Device-pixel-ratio range for the canvas: clamped so 3× phones don't render 9× pixels. */
  dpr: [number, number];
  antialias: boolean;
  curvedScreenColumns: number;
  headSegments: number;
  /** Seat model detail: rounded cushions and backs, or plain boxes. */
  seatDetail: 'high' | 'low';
  /** Light washes from sconces and step lights (additive layers). */
  atmosphere: boolean;
  /** Width in pixels of the picture texture (the film's poster on the screen). */
  screenTextureWidth: number;
  /**
   * Cinematic post-processing: ambient occlusion, restrained bloom on the light sources,
   * ACES filmic tone mapping in the composer and a soft vignette.
   */
  postprocessing: boolean;
  /** Soft shadow maps (rendered once, not every frame) and the room's area lights. */
  shadows: boolean;
  shadowMapSize: number;
}

export function qualitySettings(tier: QualityTier): QualitySettings {
  return tier === 'high'
    ? {
        dpr: [1, 2],
        antialias: true,
        curvedScreenColumns: 32,
        headSegments: 10,
        seatDetail: 'high',
        atmosphere: true,
        screenTextureWidth: 1536,
        postprocessing: true,
        shadows: true,
        shadowMapSize: 2048,
      }
    : {
        dpr: [1, 1],
        antialias: false,
        curvedScreenColumns: 12,
        headSegments: 6,
        seatDetail: 'low',
        atmosphere: false,
        screenTextureWidth: 1024,
        postprocessing: false,
        shadows: false,
        shadowMapSize: 512,
      };
}

/** Testers can force a tier with localStorage `theatre-buddy:3d-quality` = "high" | "low". */
const OVERRIDE_KEY = 'theatre-buddy:3d-quality';

export function detectQuality(probe: WebGLProbe): QualityTier {
  try {
    const forced = window.localStorage?.getItem(OVERRIDE_KEY);
    if (forced === 'high' || forced === 'low') return forced;
  } catch {
    // Storage can be blocked; detection still works.
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return qualityTier({
    renderer: probe.renderer,
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
  });
}
