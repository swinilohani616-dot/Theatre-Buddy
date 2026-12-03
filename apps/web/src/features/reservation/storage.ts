/**
 * Per-tab storage for the reservation flow (sessionStorage: survives a reload or the
 * sign-in round trip, never shared with other tabs, gone when the tab closes).
 */

const selectionKey = (showId: string) => `tb:pending-selection:${showId}`;
const attemptKey = (showId: string) => `tb:hold-attempt:${showId}`;

function read<T>(key: string): T | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or disabled: the flow still works, it just won't survive a reload.
  }
}

/** Keeps the selection while the customer signs in. */
export function savePendingSelection(showId: string, seatIds: string[]): void {
  write(selectionKey(showId), seatIds);
}

/** The selection saved before signing in (empty if none). */
export function readPendingSelection(showId: string): string[] {
  const seatIds = read<unknown>(selectionKey(showId));
  return Array.isArray(seatIds) ? seatIds.filter((id): id is string => typeof id === 'string') : [];
}

export function clearPendingSelection(showId: string): void {
  sessionStorage.removeItem(selectionKey(showId));
}

interface Attempt {
  key: string;
  seatIds: string[];
}

const sameSeats = (a: string[], b: string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

/**
 * The Idempotency-Key for reserving exactly these seats. The same key is reused until the
 * attempt gets a definite answer, so a retry after a lost response (or a reload while the
 * request was in flight) returns the original hold instead of failing against itself.
 */
export function attemptKeyFor(showId: string, seatIds: string[]): string {
  const existing = read<Attempt>(attemptKey(showId));
  if (existing && typeof existing.key === 'string' && sameSeats(existing.seatIds, seatIds)) {
    return existing.key;
  }
  const key = crypto.randomUUID();
  write(attemptKey(showId), { key, seatIds });
  return key;
}

/** The attempt got a definite answer (success or a business error): the next one is new. */
export function clearAttempt(showId: string): void {
  sessionStorage.removeItem(attemptKey(showId));
}
