import { DomainError } from '../../../platform/http/domain-error.js';

/**
 * Keyset cursor for the admin theatre list, ordered by (name, id). Unlike an offset it stays
 * correct while theatres are added or renamed between pages. Opaque to clients (base64url JSON).
 */
export interface VenueCursor {
  name: string;
  id: string;
}

export function encodeVenueCursor(cursor: VenueCursor): string {
  return Buffer.from(JSON.stringify({ n: cursor.name, i: cursor.id })).toString('base64url');
}

export function decodeVenueCursor(raw: string | undefined): VenueCursor | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString()) as {
      n?: unknown;
      i?: unknown;
    };
    if (
      typeof value.n === 'string' &&
      typeof value.i === 'string' &&
      /^[0-9a-f-]{36}$/.test(value.i)
    ) {
      return { name: value.n, id: value.i };
    }
  } catch {
    // fall through to the error below
  }
  throw new DomainError('VALIDATION_FAILED', {
    fields: [{ path: 'cursor', message: 'Invalid cursor' }],
  });
}
