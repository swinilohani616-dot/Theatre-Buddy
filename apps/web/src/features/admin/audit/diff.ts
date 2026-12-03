/**
 * A field-by-field comparison of an audit entry's `before` and `after` JSON, for the diff
 * view. Nested objects and arrays are flattened to paths (`discount.percentBps`,
 * `prices[0].amountMinor`) so each changed leaf gets its own row.
 */

export type DiffKind = 'added' | 'removed' | 'changed' | 'unchanged';

export interface DiffRow {
  path: string;
  kind: DiffKind;
  before: unknown;
  after: unknown;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Flattens JSON to leaf paths. Empty objects/arrays are kept as leaves so they still show. */
export function flatten(value: unknown, prefix = '', out = new Map<string, unknown>()) {
  if (isPlainObject(value) && Object.keys(value).length > 0) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  } else if (Array.isArray(value) && value.length > 0) {
    value.forEach((child, index) => flatten(child, `${prefix}[${index}]`, out));
  } else if (prefix !== '' || value !== null) {
    out.set(prefix || '(value)', value);
  }
  return out;
}

export function diffJson(before: unknown, after: unknown): DiffRow[] {
  const a = flatten(before);
  const b = flatten(after);
  const paths = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) =>
    x.localeCompare(y, 'en', { numeric: true }),
  );
  return paths.map((path) => {
    const inBefore = a.has(path);
    const inAfter = b.has(path);
    const kind: DiffKind = !inBefore
      ? 'added'
      : !inAfter
        ? 'removed'
        : JSON.stringify(a.get(path)) === JSON.stringify(b.get(path))
          ? 'unchanged'
          : 'changed';
    return { path, kind, before: a.get(path), after: b.get(path) };
  });
}

/** How a leaf value is shown in the diff table. */
export function formatValue(value: unknown): string {
  if (value === undefined) return '';
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}
