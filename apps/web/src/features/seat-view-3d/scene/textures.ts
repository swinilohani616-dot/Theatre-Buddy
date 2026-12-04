import { CanvasTexture, LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace } from 'three';

/**
 * Small procedural textures for the auditorium's materials, drawn once into canvases (no
 * downloads, no high-resolution images): carpet pile, upholstery weave, acoustic fabric
 * and soft light falloffs for additive light washes. Each returns null outside a browser
 * (tests) so callers fall back to plain colours. Callers own and dispose the textures.
 */

/** Deterministic pseudo-random numbers, so the textures are the same on every load. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const element = document.createElement('canvas');
  element.width = size;
  element.height = size;
  const ctx = element.getContext('2d');
  return ctx ? [element, ctx] : null;
}

function tiled(element: HTMLCanvasElement, colour: boolean): CanvasTexture {
  const texture = new CanvasTexture(element);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = colour ? SRGBColorSpace : LinearSRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Cut-pile cinema carpet: fine fibre noise with a faint small diamond pattern. Used as a
 * grey `map` (multiplied by the carpet colour) and as a `bumpMap`.
 */
export function carpetTexture(): CanvasTexture | null {
  const made = canvas(256);
  if (!made) return null;
  const [element, ctx] = made;
  const rand = random(7);
  const image = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      // Diamond lattice every 32 px, very low contrast.
      const u = ((x + y) % 32) / 32;
      const v = ((x - y + 256) % 32) / 32;
      const lattice = Math.min(u, 1 - u, v, 1 - v) < 0.06 ? -14 : 0;
      const value = 205 + lattice + (rand() - 0.5) * 70;
      const i = (y * 256 + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = Math.max(0, Math.min(255, value));
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return tiled(element, true);
}

/** Upholstery: a tight basket weave with fibre noise, as a bump map. */
export function weaveTexture(): CanvasTexture | null {
  const made = canvas(128);
  if (!made) return null;
  const [element, ctx] = made;
  const rand = random(11);
  const image = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const cellX = Math.floor(x / 4);
      const cellY = Math.floor(y / 4);
      const across = (cellX + cellY) % 2 === 0;
      const phase = across ? (x % 4) / 4 : (y % 4) / 4;
      const thread = Math.sin(phase * Math.PI) * 60;
      const value = 150 + thread + (rand() - 0.5) * 40;
      const i = (y * 128 + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = Math.max(0, Math.min(255, value));
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return tiled(element, false);
}

/** Acoustic fabric: fine vertical ribs and noise, as a grey map and bump map. */
export function acousticTexture(): CanvasTexture | null {
  const made = canvas(128);
  if (!made) return null;
  const [element, ctx] = made;
  const rand = random(23);
  const image = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const rib = Math.sin((x / 128) * Math.PI * 2 * 16) * 16;
      const value = 215 + rib + (rand() - 0.5) * 30;
      const i = (y * 128 + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = Math.max(0, Math.min(255, value));
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return tiled(element, true);
}

/**
 * A soft falloff for additive light washes, white at the centre line and black at the
 * edges. `shape` "radial" is a round pool; "strip" falls off across the width and softly
 * at both ends (the wash beside a vertical LED strip).
 */
export function falloffTexture(shape: 'radial' | 'strip'): CanvasTexture | null {
  const size = 64;
  const made = canvas(size);
  if (!made) return null;
  const [element, ctx] = made;
  if (shape === 'radial') {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgb(255,255,255)');
    gradient.addColorStop(0.3, 'rgb(120,120,120)');
    gradient.addColorStop(1, 'rgb(0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  } else {
    const image = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const along = Math.sin((y / (size - 1)) * Math.PI) ** 0.6;
      for (let x = 0; x < size; x++) {
        const across = Math.abs(x / (size - 1) - 0.5) * 2;
        const value = 255 * along * Math.exp(-across * across * 7);
        const i = (y * size + x) * 4;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A rounded-rectangle halo (black inside, glowing at the border, fading out) for the screen edge. */
export function edgeGlowTexture(aspect: number): CanvasTexture | null {
  const height = 64;
  const width = Math.max(64, Math.min(512, Math.round(height * aspect)));
  if (typeof document === 'undefined') return null;
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const ctx = element.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(width, height);
  // Normalised distance outside an inner rectangle that spans most of the texture.
  const inset = 0.16;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const v = y / (height - 1);
      const dx = Math.max(0, inset - u, u - (1 - inset)) / inset;
      const dy = Math.max(0, inset - v, v - (1 - inset)) / inset;
      const d = Math.hypot(dx, dy);
      const value = d <= 0 ? 0 : 255 * Math.exp(-d * 5.5) * Math.min(1, d * 10);
      const i = (y * width + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new CanvasTexture(element);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
