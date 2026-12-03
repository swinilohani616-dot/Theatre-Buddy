import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  LIVE_CLIENT_EVENTS,
  LIVE_SERVER_EVENTS,
  seatStatusChangedSchema,
  showResyncRequiredSchema,
  showSubscribeAckSchema,
  type SeatMap,
  type SeatStatusChanged,
} from '@theatre-buddy/contracts';
import { useEffect, useState } from 'react';
import { seatingKeys } from '../api/seating';
import { acquireLiveSocket, emitWithAck, releaseLiveSocket } from './live-socket';

/** `connecting` until the first subscription succeeds; `paused` while disconnected. */
export type LiveStatus = 'connecting' | 'live' | 'paused';

/**
 * Applies a delta to a seat-map snapshot when it is the very next version, and reports
 * what to do otherwise. Pure, so the ordering rule is unit tested (docs/02 §5).
 */
export function applySeatDelta(
  snapshot: SeatMap | undefined,
  delta: SeatStatusChanged,
): { kind: 'applied'; next: SeatMap } | { kind: 'ignore' } | { kind: 'refetch' } {
  if (!snapshot || delta.showId !== snapshot.showId) return { kind: 'ignore' };
  if (delta.version <= snapshot.version) return { kind: 'ignore' }; // already seen
  if (delta.version !== snapshot.version + 1) return { kind: 'refetch' }; // a gap
  const changes = new Map(delta.changes);
  return {
    kind: 'applied',
    next: {
      ...snapshot,
      version: delta.version,
      seats: snapshot.seats.map(([id, state]) => [id, changes.get(id) ?? state]),
    },
  };
}

function refetchSeatMap(queryClient: QueryClient, showId: string): void {
  void queryClient.invalidateQueries({ queryKey: seatingKeys.seatMap(showId) });
}

/**
 * Keeps the show's seat-map query live over Socket.IO. Contiguous deltas patch the cached
 * snapshot in place; gaps, resync requests and reconnects refetch it over HTTP. WebSocket
 * delivery is only an optimisation: the caller keeps polling while the status is not `live`.
 */
export function useShowLiveUpdates(showId: string): LiveStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<LiveStatus>('connecting');

  useEffect(() => {
    const socket = acquireLiveSocket();
    const key = seatingKeys.seatMap(showId);
    let disposed = false;

    const subscribe = async () => {
      const knownVersion = queryClient.getQueryData<SeatMap>(key)?.version;
      const raw = await emitWithAck(socket, LIVE_CLIENT_EVENTS.showSubscribe, {
        showId,
        ...(knownVersion !== undefined && { knownVersion }),
      });
      const ack = showSubscribeAckSchema.safeParse(raw);
      if (disposed || !ack.success || !ack.data.ok) return;
      setStatus('live');
      if (ack.data.resync) refetchSeatMap(queryClient, showId);
    };
    const onConnect = () => void subscribe();
    const onDisconnect = () => setStatus('paused');
    const onDelta = (payload: unknown) => {
      const delta = seatStatusChangedSchema.safeParse(payload);
      if (!delta.success || delta.data.showId !== showId) return;
      const result = applySeatDelta(queryClient.getQueryData<SeatMap>(key), delta.data);
      if (result.kind === 'applied') queryClient.setQueryData(key, result.next);
      else if (result.kind === 'refetch') refetchSeatMap(queryClient, showId);
    };
    const onResync = (payload: unknown) => {
      const message = showResyncRequiredSchema.safeParse(payload);
      if (message.success && message.data.showId === showId) refetchSeatMap(queryClient, showId);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on(LIVE_SERVER_EVENTS.seatStatusChanged, onDelta);
    socket.on(LIVE_SERVER_EVENTS.showResyncRequired, onResync);
    if (socket.connected) onConnect();

    return () => {
      disposed = true;
      if (socket.connected) socket.emit(LIVE_CLIENT_EVENTS.showUnsubscribe, { showId });
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
      socket.off(LIVE_SERVER_EVENTS.seatStatusChanged, onDelta);
      socket.off(LIVE_SERVER_EVENTS.showResyncRequired, onResync);
      releaseLiveSocket();
    };
  }, [showId, queryClient]);

  return status;
}
