import { DomainError } from '../../platform/http/domain-error.js';

/**
 * Minimum `word_similarity` for a typo to count as a match. Measured on PostgreSQL 18:
 * "galxy"→"Galaxy Central" 0.50, "projectr"→"…Projector" 0.78, and the letter swap
 * "lantrens"→"Paper Lanterns" 0.44; unrelated words ("cinema", "orbit") score ≤ 0.14.
 * 0.40 accepts common typos, including transpositions, with a wide margin over noise.
 */
export const TYPO_SIMILARITY_THRESHOLD = 0.4;

/**
 * Builds a prefix tsquery from free text: "gal cent" → "gal:* & cent:*".
 * Only letters, combining marks and digits survive, so input can never inject tsquery operators.
 * Returns null when nothing searchable remains.
 */
export function toPrefixTsQuery(text: string): string | null {
  // \p{M} keeps combining marks (e.g. Devanagari vowel signs) inside words; without it
  // "सिनेमा" would be split into single consonants.
  const tokens =
    text
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu)
      ?.slice(0, 8) ?? [];
  return tokens.length === 0 ? null : tokens.map((token) => `${token}:*`).join(' & ');
}

/** Opaque cursor for offset pagination of ranked results (docs/04 §1). */
export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString('base64url');
}

export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as { o?: unknown };
    if (
      typeof value.o === 'number' &&
      Number.isInteger(value.o) &&
      value.o >= 0 &&
      value.o <= 10_000
    ) {
      return value.o;
    }
  } catch {
    // fall through
  }
  throw new DomainError('VALIDATION_FAILED', {
    fields: [{ path: 'cursor', message: 'Invalid cursor' }],
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Public pages address theatres and movies by slug; the API also accepts IDs. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}
