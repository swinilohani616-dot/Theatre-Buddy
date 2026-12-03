import { describe, expect, it } from 'vitest';
import { DomainError } from '../../platform/http/domain-error.js';
import { todayIn } from './discovery.service.js';
import { decodeCursor, encodeCursor, isUuid, toPrefixTsQuery } from './search-query.js';

describe('toPrefixTsQuery', () => {
  it('turns words into AND-ed prefix terms', () => {
    expect(toPrefixTsQuery('Gal Cent')).toBe('gal:* & cent:*');
  });

  it('strips tsquery operators so input cannot change the query structure', () => {
    expect(toPrefixTsQuery("gal' | !x & (y):*")).toBe('gal:* & x:* & y:*');
    expect(toPrefixTsQuery('***')).toBeNull();
  });

  it('keeps non-Latin letters and caps the number of terms', () => {
    expect(toPrefixTsQuery('सिनेमा हॉल')).toBe('सिनेमा:* & हॉल:*');
    expect(toPrefixTsQuery('a b c d e f g h i j')?.split(' & ')).toHaveLength(8);
  });
});

describe('cursors', () => {
  it('round-trips offsets', () => {
    expect(decodeCursor(encodeCursor(40))).toBe(40);
    expect(decodeCursor(undefined)).toBe(0);
  });

  it.each([
    'garbage',
    encodeCursor(-1),
    Buffer.from('{"o":1.5}').toString('base64url'),
    encodeCursor(99_999),
  ])('rejects invalid cursor %s', (cursor) => {
    expect(() => decodeCursor(cursor)).toThrow(DomainError);
  });
});

describe('todayIn', () => {
  it("uses the time zone's calendar date, not UTC's", () => {
    const instant = new Date('2026-12-20T20:00:00Z'); // 01:30 on the 21st in India
    expect(todayIn('Asia/Kolkata', instant)).toBe('2026-12-21');
    expect(todayIn('Europe/London', instant)).toBe('2026-12-20');
    expect(todayIn('America/Los_Angeles', instant)).toBe('2026-12-20');
  });
});

describe('isUuid', () => {
  it('distinguishes ids from slugs', () => {
    expect(isUuid('019b1a2c-3d4e-7f00-8a1b-2c3d4e5f6a7b')).toBe(true);
    expect(isUuid('galaxy-central-pune')).toBe(false);
  });
});
