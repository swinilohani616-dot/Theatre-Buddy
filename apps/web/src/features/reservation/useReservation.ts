import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  holdExpiredSchema,
  holdExpiringSchema,
  LIVE_CLIENT_EVENTS,
  LIVE_SERVER_EVENTS,
  seatUnavailableMetaSchema,
} from '@theatre-buddy/contracts';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../api/client';
import { createHold, extendHold, fetchMyHold, holdKeys, releaseHold } from '../../api/holds';
import { seatingKeys } from '../../api/seating';
import { getAccessToken, useSession } from '../../auth/session';
import { acquireLiveSocket, releaseLiveSocket } from '../../realtime/live-socket';
import { isLive, remainingMs, timed, type TimedHold } from './countdown';
import { attemptKeyFor, clearAttempt } from './storage';

export type ReserveOutcome =
  | { kind: 'held' }
  | { kind: 'sign-in' }
  | { kind: 'conflict'; seatIds: string[] }
  | { kind: 'error'; message: string };

/** Network failures are retried with the same Idempotency-Key (docs/08 §4.7). */
const NETWORK_RETRIES = 3;
const isNetworkError = (error: unknown) =>
  error instanceof ApiError && error.code === 'NETWORK_ERROR';

function messageFor(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something unexpected happened. Try again.';
  switch (error.code) {
    case 'NETWORK_ERROR':
      return 'Could not reach Theatre Buddy. Check your connection and try again.';
    case 'SHOW_NOT_ON_SALE':
      return 'Tickets for this show are no longer on sale.';
    case 'TOO_MANY_SEATS':
      return 'You can reserve up to 10 seats in one booking.';
    case 'RATE_LIMITED':
      return 'Too many attempts. Wait a minute, then try again.';
    default:
      return error.message;
  }
}

/**
 * The customer's seat reservation for one show: the live hold (restored on reload or from a
 * second device), reserving with an idempotent retrying request, the one-time extension,
 * releasing, and expiry (by countdown or by the server's `hold:expired` event).
 */
export function useReservation(showId: string) {
  const queryClient = useQueryClient();
  const { status: sessionStatus } = useSession();
  const signedIn = sessionStatus === 'authenticated';
  const key = holdKeys.mine(showId);
  const [expired, setExpired] = useState(false);
  const [expiringSoon, setExpiringSoon] = useState(false);

  const mine = useQuery({
    queryKey: key,
    queryFn: async ({ signal }): Promise<TimedHold | null> => {
      const { hold } = await fetchMyHold(showId, { signal });
      return hold ? timed(hold) : null;
    },
    enabled: signedIn,
    staleTime: 30_000,
  });
  const current = signedIn && isLive(mine.data?.hold) ? mine.data : null;
  const holdId = current?.hold.holdId;

  const refreshSeatMap = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: seatingKeys.seatMap(showId) }),
    [queryClient, showId],
  );

  const markExpired = useCallback(() => {
    queryClient.setQueryData<TimedHold | null>(key, null);
    setExpired(true);
    setExpiringSoon(false);
    refreshSeatMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is derived from showId
  }, [queryClient, showId, refreshSeatMap]);

  // Expire locally when the countdown reaches zero (the server would agree: one clock).
  useEffect(() => {
    if (!current) return;
    const left = remainingMs(current);
    const warnIn = left - 60_000;
    const warn = setTimeout(() => setExpiringSoon(true), Math.max(0, warnIn));
    const end = setTimeout(markExpired, left);
    return () => {
      clearTimeout(warn);
      clearTimeout(end);
    };
  }, [current, markExpired]);

  // The hold's private room: expiry and "one minute left" notices from the server.
  useEffect(() => {
    if (!holdId) return;
    const socket = acquireLiveSocket();
    const join = () =>
      socket.emit(LIVE_CLIENT_EVENTS.holdSubscribe, {
        holdId,
        token: getAccessToken() ?? undefined,
      });
    const onExpired = (payload: unknown) => {
      const event = holdExpiredSchema.safeParse(payload);
      if (event.success && event.data.holdId === holdId) markExpired();
    };
    const onExpiring = (payload: unknown) => {
      const event = holdExpiringSchema.safeParse(payload);
      if (event.success && event.data.holdId === holdId) setExpiringSoon(true);
    };
    socket.on('connect', join);
    socket.on(LIVE_SERVER_EVENTS.holdExpired, onExpired);
    socket.on(LIVE_SERVER_EVENTS.holdExpiring, onExpiring);
    if (socket.connected) join();
    return () => {
      socket.off('connect', join);
      socket.off(LIVE_SERVER_EVENTS.holdExpired, onExpired);
      socket.off(LIVE_SERVER_EVENTS.holdExpiring, onExpiring);
      releaseLiveSocket();
    };
  }, [holdId, markExpired]);

  const create = useMutation({
    mutationFn: ({ seatIds, idempotencyKey }: { seatIds: string[]; idempotencyKey: string }) =>
      createHold(showId, seatIds, idempotencyKey),
    retry: (failures, error) => isNetworkError(error) && failures < NETWORK_RETRIES,
    retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 4_000),
  });

  const reserve = useCallback(
    async (seatIds: string[]): Promise<ReserveOutcome> => {
      if (!signedIn) return { kind: 'sign-in' };
      const idempotencyKey = attemptKeyFor(showId, seatIds);
      try {
        const hold = await create.mutateAsync({ seatIds, idempotencyKey });
        clearAttempt(showId);
        setExpired(false);
        setExpiringSoon(false);
        queryClient.setQueryData<TimedHold | null>(key, timed(hold));
        refreshSeatMap();
        return { kind: 'held' };
      } catch (error) {
        // After a network failure the outcome is unknown: keep the key for the next try.
        if (!isNetworkError(error)) clearAttempt(showId);
        if (error instanceof ApiError) {
          if (error.code === 'UNAUTHENTICATED' || error.code === 'TOKEN_EXPIRED') {
            return { kind: 'sign-in' };
          }
          if (error.code === 'SEAT_UNAVAILABLE') {
            const meta = seatUnavailableMetaSchema.safeParse(error.meta);
            refreshSeatMap();
            return { kind: 'conflict', seatIds: meta.success ? meta.data.unavailableSeatIds : [] };
          }
          if (error.code === 'HOLD_LIMIT_REACHED') {
            await queryClient.invalidateQueries({ queryKey: key });
            return { kind: 'held' };
          }
        }
        return { kind: 'error', message: messageFor(error) };
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is derived from showId
    [signedIn, showId, create, queryClient, refreshSeatMap],
  );

  const extend = useMutation({
    mutationFn: (id: string) => extendHold(id),
    onSuccess: (hold) => {
      setExpiringSoon(false);
      queryClient.setQueryData<TimedHold | null>(key, timed(hold));
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'HOLD_EXPIRED') markExpired();
    },
  });

  const release = useMutation({
    mutationFn: (id: string) => releaseHold(id),
    onSuccess: () => {
      queryClient.setQueryData<TimedHold | null>(key, null);
      setExpiringSoon(false);
      refreshSeatMap();
    },
  });

  return {
    /** The live hold, if any, with its clock offset. */
    current,
    loading: signedIn && mine.isPending,
    reserving: create.isPending,
    expired,
    expiringSoon,
    dismissExpired: () => setExpired(false),
    reserve,
    extend: () => (holdId ? extend.mutate(holdId) : undefined),
    extending: extend.isPending,
    extendError:
      extend.error && !(extend.error instanceof ApiError && extend.error.code === 'HOLD_EXPIRED')
        ? messageFor(extend.error)
        : null,
    /** Releases the hold; resolves with the seats it held, so the selection can be kept. */
    release: async (): Promise<string[]> => {
      if (!current) return [];
      const seatIds = current.hold.seatIds;
      await release.mutateAsync(current.hold.holdId);
      return seatIds;
    },
    releasing: release.isPending,
    releaseError: release.error ? messageFor(release.error) : null,
  };
}
