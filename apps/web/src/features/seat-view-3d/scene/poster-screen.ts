/**
 * What the screen shows (pure, unit tested). With the film's poster (a TMDB image, loaded
 * with CORS so it can be drawn into a texture) the picture is a blurred, darkened backdrop
 * of the poster filling the screen, the poster itself letterboxed at full height, and the
 * film's title. Without a poster, while it loads, or when it fails (network, CORS), the
 * screen is the warm glow of an empty, lit screen.
 */

export type PosterStatus = 'idle' | 'loading' | 'loaded' | 'failed';
export type Picture = 'glow' | 'poster';

/** Only http(s) URLs are fetched; anything else is treated as "no poster". */
export function usablePosterUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url, 'https://invalid.invalid');
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export function screenPicture(url: string | null | undefined, status: PosterStatus): Picture {
  return usablePosterUrl(url) && status === 'loaded' ? 'poster' : 'glow';
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PosterLayout {
  /** The poster scaled to cover the whole picture (drawn blurred and dimmed). */
  backdrop: Rect;
  /** The poster at full size, letterboxed. */
  poster: Rect;
  /** Title block to the right of the poster; null when the picture is too narrow for it. */
  title: { x: number; y: number; maxWidth: number; size: number } | null;
}

/**
 * Lays the poster out on a picture of `width` × `height` pixels. Cinema screens are wide
 * (1.9:1 IMAX to 2.39:1 scope) and posters tall (2:3), so the poster stands at 82% of the
 * height left of centre with the title beside it; on a squarer picture the poster is
 * centred and the title left out.
 */
export function posterLayout(
  width: number,
  height: number,
  posterWidth: number,
  posterHeight: number,
): PosterLayout {
  const posterAspect = posterWidth / Math.max(1, posterHeight);
  const cover = Math.max(width / Math.max(1, posterWidth), height / Math.max(1, posterHeight));
  const backdrop = {
    width: posterWidth * cover,
    height: posterHeight * cover,
    x: (width - posterWidth * cover) / 2,
    y: (height - posterHeight * cover) / 2,
  };
  const ph = height * 0.82;
  const pw = Math.min(ph * posterAspect, width * 0.9);
  const posterH = pw / posterAspect;
  const wide = width / height >= 1.5;
  const posterX = wide ? width * 0.3 - pw / 2 : (width - pw) / 2;
  const poster = { x: posterX, y: (height - posterH) / 2, width: pw, height: posterH };
  const titleX = poster.x + pw + width * 0.05;
  const title = wide
    ? {
        x: titleX,
        y: height / 2,
        maxWidth: Math.max(0, width * 0.94 - titleX),
        size: Math.round(height * 0.11),
      }
    : null;
  return { backdrop, poster, title };
}

/** Splits a title into at most `maxLines` lines that fit `maxWidth` (by a measuring function). */
export function wrapTitle(
  title: string,
  maxWidth: number,
  measure: (text: string) => number,
  maxLines = 3,
): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = `${kept[maxLines - 1]}…`;
  return kept;
}
