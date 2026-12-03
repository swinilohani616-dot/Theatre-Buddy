import { z } from 'zod';
import { SEAT_STATE_CODES } from './layout.js';

/**
 * Socket.IO contract (docs/04 §12). Namespace `/live`, default path `/socket.io`.
 * WebSocket delivery is an optimisation: every delta carries the show's availability
 * version, and clients refetch the seat map whenever they detect a gap.
 */

export const LIVE_NAMESPACE = '/live';
export const LIVE_SOCKET_PATH = '/socket.io';

/** Client → server event names. */
export const LIVE_CLIENT_EVENTS = {
  showSubscribe: 'show:subscribe',
  showUnsubscribe: 'show:unsubscribe',
  holdSubscribe: 'hold:subscribe',
  ping: 'ping',
} as const;

/** Server → client event names. */
export const LIVE_SERVER_EVENTS = {
  seatStatusChanged: 'seat:status_changed',
  showResyncRequired: 'show:resync_required',
  holdExpiring: 'hold:expiring',
  holdExpired: 'hold:expired',
} as const;

export const showSubscribeSchema = z.object({
  showId: z.uuid(),
  knownVersion: z.number().int().min(0).optional(),
});
export type ShowSubscribe = z.infer<typeof showSubscribeSchema>;

export const showSubscribeAckSchema = z.object({
  ok: z.boolean(),
  currentVersion: z.number().int().optional(),
  /** True when `knownVersion` is stale: refetch the seat map. */
  resync: z.boolean().optional(),
  error: z.string().optional(),
});
export type ShowSubscribeAck = z.infer<typeof showSubscribeAckSchema>;

export const showUnsubscribeSchema = z.object({ showId: z.uuid() });

/** `token` lets a client re-authenticate with a fresh access token without reconnecting. */
export const holdSubscribeSchema = z.object({ holdId: z.uuid(), token: z.string().optional() });
export const ackSchema = z.object({ ok: z.boolean(), error: z.string().optional() });
export type Ack = z.infer<typeof ackSchema>;

export const pingSchema = z.object({ t: z.number() });
export const pongSchema = z.object({ t: z.number(), serverTime: z.string() });

/** Seat changes in a delta: `[seatId, state]`. */
export const seatChangeSchema = z.tuple([z.string(), z.enum(SEAT_STATE_CODES)]);
export type SeatChange = z.infer<typeof seatChangeSchema>;

export const seatStatusChangedSchema = z.object({
  showId: z.string(),
  version: z.number().int(),
  changes: z.array(seatChangeSchema),
});
export type SeatStatusChanged = z.infer<typeof seatStatusChangedSchema>;

export const showResyncRequiredSchema = z.object({
  showId: z.string(),
  version: z.number().int(),
});
export type ShowResyncRequired = z.infer<typeof showResyncRequiredSchema>;

export const holdExpiringSchema = z.object({
  holdId: z.string(),
  expiresAt: z.string(),
  secondsLeft: z.number().int(),
});
export type HoldExpiring = z.infer<typeof holdExpiringSchema>;

export const holdExpiredSchema = z.object({
  holdId: z.string(),
  releasedSeatIds: z.array(z.string()),
});
export type HoldExpired = z.infer<typeof holdExpiredSchema>;
