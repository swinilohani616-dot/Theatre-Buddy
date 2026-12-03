import { describe, expect, it } from 'vitest';
import { diffJson, flatten, formatValue } from './diff';

describe('audit diff', () => {
  it('flattens nested objects and arrays to paths', () => {
    expect(Object.fromEntries(flatten({ a: 1, b: { c: [{ d: 2 }, 3] }, e: {}, f: [] }))).toEqual({
      a: 1,
      'b.c[0].d': 2,
      'b.c[1]': 3,
      e: {},
      f: [],
    });
  });

  it('marks added, removed, changed and unchanged fields', () => {
    const rows = diffJson(
      { status: 'ACTIVE', discount: { type: 'PERCENT', percentBps: 2000 }, gone: 1 },
      { status: 'INACTIVE', discount: { type: 'PERCENT', percentBps: 2000 }, added: true },
    );
    expect(rows.map((r) => [r.path, r.kind])).toEqual([
      ['added', 'added'],
      ['discount.percentBps', 'unchanged'],
      ['discount.type', 'unchanged'],
      ['gone', 'removed'],
      ['status', 'changed'],
    ]);
  });

  it('handles creations and deletions (one side null)', () => {
    expect(diffJson(null, { role: 'STAFF' })).toEqual([
      { path: 'role', kind: 'added', before: undefined, after: 'STAFF' },
    ]);
    expect(diffJson({ role: 'STAFF' }, null).map((r) => r.kind)).toEqual(['removed']);
    expect(diffJson(null, null)).toEqual([]);
    expect(diffJson(5, 6)).toEqual([{ path: '(value)', kind: 'changed', before: 5, after: 6 }]);
  });

  it('sorts array indexes numerically', () => {
    const after = { list: Array.from({ length: 11 }, (_, i) => i) };
    expect(
      diffJson(null, after)
        .map((r) => r.path)
        .slice(0, 3),
    ).toEqual(['list[0]', 'list[1]', 'list[2]']);
    expect(diffJson(null, after).at(-1)!.path).toBe('list[10]');
  });

  it('formats values for display', () => {
    expect(formatValue('x')).toBe('x');
    expect(formatValue(null)).toBe('null');
    expect(formatValue({ a: 1 })).toBe('{"a":1}');
    expect(formatValue(undefined)).toBe('');
  });
});
