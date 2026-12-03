import { DomainError } from '../../../platform/http/domain-error.js';

/**
 * Keyset paging for the admin lists. Every list here is ordered by a time-ordered key
 * (UUIDv7 ids, or the audit log's identity column) descending, so the cursor is simply the
 * last key seen, base64url-encoded to keep it opaque. (Ordering by `created_at` would need
 * microsecond-exact cursors, which JavaScript dates cannot carry.)
 */
export function encodeCursor(key: string): string {
  return Buffer.from(key, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string | undefined, pattern: RegExp): string | undefined {
  if (cursor === undefined) return undefined;
  const key = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!pattern.test(key)) {
    throw new DomainError('VALIDATION_FAILED', {
      fields: [{ path: 'cursor', message: 'This cursor is not valid' }],
    });
  }
  return key;
}

export const UUID_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const BIGINT_KEY = /^[1-9][0-9]{0,18}$/;

/** Splits a "limit + 1" result into a page and the cursor for the next one. */
export function toPage<T>(
  rows: T[],
  limit: number,
  keyOf: (row: T) => string,
): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: rows.length > limit && last ? encodeCursor(keyOf(last)) : null,
  };
}

/** Escapes LIKE wildcards so user input matches literally. */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * A timestamp from a raw `db.execute` row (Drizzle returns `timestamptz` there as PostgreSQL
 * text, e.g. "2026-12-03 20:12:52.822681+00") or from the query builder (a Date), as ISO 8601.
 */
export function toIso(value: Date | string): string {
  if (value instanceof Date) return value.toISOString();
  const normalised = value
    .replace(' ', 'T')
    .replace(/([+-]\d\d)$/, '$1:00')
    .replace(/([+-]\d\d)(\d\d)$/, '$1:$2');
  const date = new Date(normalised);
  if (Number.isNaN(date.getTime())) throw new Error(`Unexpected timestamp ${value}`);
  return date.toISOString();
}

export const iso = (value: Date | string | null): string | null =>
  value === null ? null : toIso(value);
