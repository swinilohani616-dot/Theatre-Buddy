import type { SeatChange } from '@theatre-buddy/contracts';

/** Channel the worker's outbox relay publishes on and every API instance LISTENs to. */
export const LIVE_EVENTS_CHANNEL = 'live_events';

/**
 * A message on `live_events`: the outbox event type plus its payload. When the payload
 * would exceed PostgreSQL's 8 KB NOTIFY limit, the relay sends only the identifying fields
 * with `truncated: true` and clients refetch over HTTP (docs/02 §5).
 */
export type LiveMessage =
  | {
      type: 'seats.changed';
      showId: string;
      version: number;
      changes?: SeatChange[];
      truncated?: boolean;
    }
  | { type: 'show.resync'; showId: string; version: number }
  | { type: 'hold.expiring'; holdId: string; expiresAt: string; secondsLeft: number }
  | { type: 'hold.expired'; holdId: string; releasedSeatIds?: string[]; truncated?: boolean };

const TYPES = new Set(['seats.changed', 'show.resync', 'hold.expiring', 'hold.expired']);

/** Parses a NOTIFY payload; unknown or malformed messages are ignored (undefined). */
export function parseLiveMessage(payload: string | undefined): LiveMessage | undefined {
  if (!payload) return undefined;
  try {
    const value = JSON.parse(payload) as { type?: unknown };
    return typeof value.type === 'string' && TYPES.has(value.type)
      ? (value as LiveMessage)
      : undefined;
  } catch {
    return undefined;
  }
}
