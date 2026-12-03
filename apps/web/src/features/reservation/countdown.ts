import type { Hold } from '@theatre-buddy/contracts';

/**
 * A hold plus the offset between the server's clock and this device's clock, measured when
 * the response arrived. Countdowns use server time (docs/08 §4.2), so a device whose clock
 * is wrong still shows the right number of minutes.
 */
export interface TimedHold {
  hold: Hold;
  /** serverTime − local time at receipt, in ms. */
  offsetMs: number;
}

export function timed(hold: Hold, receivedAt: number = Date.now()): TimedHold {
  return { hold, offsetMs: Date.parse(hold.serverTime) - receivedAt };
}

/** Milliseconds until the hold expires, on the server's clock. Never negative. */
export function remainingMs(timedHold: TimedHold, now: number = Date.now()): number {
  return Math.max(0, Date.parse(timedHold.hold.expiresAt) - (now + timedHold.offsetMs));
}

/** "7:05" */
export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** True for holds that still reserve seats. */
export const isLive = (hold: Hold | null | undefined): hold is Hold =>
  hold?.status === 'ACTIVE' || hold?.status === 'CHECKOUT';
