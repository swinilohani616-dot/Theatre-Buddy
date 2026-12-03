import { minorUnitDigits, type Money } from '@theatre-buddy/contracts';

/**
 * Colours for drawing on the stage (the black auditorium box, docs/13 §2). Category colours
 * come from the theatre's data, so they are checked against the stage before use.
 */

const STAGE_HEX = '#0d0d0d';
/** Graphics need 3:1 against their background (WCAG 1.4.11). */
const MIN_GRAPHIC_CONTRAST = 3;
const FALLBACK = 'var(--color-success-bright)';

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of `#rgb` or `#rrggbb`; null if it isn't a hex colour. */
export function luminance(hex: string): number | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  let digits = match[1]!;
  if (digits.length === 3) digits = [...digits].map((d) => d + d).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
  return 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return 1;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

const cache = new Map<string, string>();

/** The category colour if it reads on the stage, otherwise the stage's "available" green. */
export function stageOutline(colorHex: string): string {
  let colour = cache.get(colorHex);
  if (colour === undefined) {
    colour = contrastRatio(colorHex, STAGE_HEX) >= MIN_GRAPHIC_CONTRAST ? colorHex : FALLBACK;
    cache.set(colorHex, colour);
  }
  return colour;
}

/** "₹350" for whole amounts, "₹350.50" otherwise: short prices for headings and chips. */
export function formatShortPrice(money: Money, locale = 'en-IN'): string {
  const digits = minorUnitDigits(money.currency);
  const unit = 10 ** digits;
  const shown = money.amountMinor % unit === 0 ? 0 : digits;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: money.currency,
    minimumFractionDigits: shown,
    maximumFractionDigits: shown,
  }).format(money.amountMinor / unit);
}
