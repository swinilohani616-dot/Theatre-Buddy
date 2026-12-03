import { MAX_SEATS_PER_BOOKING } from '@theatre-buddy/contracts';
import { useCallback, useState } from 'react';

/**
 * "How many seats?" is asked once per browser tab (sessionStorage) and reused for every show
 * until the customer changes it.
 */
const KEY = 'tb:seat-count';

export function readSeatCount(): number | null {
  try {
    const value = Number(sessionStorage.getItem(KEY));
    return Number.isInteger(value) && value >= 1 && value <= MAX_SEATS_PER_BOOKING ? value : null;
  } catch {
    return null;
  }
}

export function saveSeatCount(count: number): void {
  try {
    sessionStorage.setItem(KEY, String(count));
  } catch {
    // Storage disabled: the count still applies on this page.
  }
}

/** The remembered seat count (null until the customer has answered) and a setter. */
export function useSeatCount(): [number | null, (count: number) => void] {
  const [count, setCount] = useState(readSeatCount);
  const update = useCallback((next: number) => {
    saveSeatCount(next);
    setCount(next);
  }, []);
  return [count, update];
}
