import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../platform/http/domain-error.js';
import { decodeCursor, encodeCursor, likePattern, toIso, toPage, UUID_KEY } from './paging.js';

describe('admin paging helpers', () => {
  it('reads PostgreSQL timestamp text and Dates as ISO 8601', () => {
    expect(toIso('2026-12-03 20:12:52.822681+00')).toBe('2026-12-03T20:12:52.822Z');
    expect(toIso('2026-12-03 20:12:52+05:30')).toBe('2026-12-03T14:42:52.000Z');
    expect(toIso(new Date('2026-12-03T00:00:00Z'))).toBe('2026-12-03T00:00:00.000Z');
    expect(() => toIso('garbage')).toThrow();
  });

  it('round-trips cursors and rejects tampered ones', () => {
    const id = '0190f0a0-0000-7000-8000-000000000001';
    expect(decodeCursor(encodeCursor(id), UUID_KEY)).toBe(id);
    expect(() => decodeCursor(encodeCursor("x' OR 1=1"), UUID_KEY)).toThrow(DomainError);
  });

  it('pages a limit+1 result', () => {
    expect(toPage([1, 2, 3], 2, String)).toEqual({ items: [1, 2], nextCursor: encodeCursor('2') });
    expect(toPage([1, 2], 2, String)).toEqual({ items: [1, 2], nextCursor: null });
  });

  it('escapes LIKE wildcards', () => {
    expect(likePattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });
});
