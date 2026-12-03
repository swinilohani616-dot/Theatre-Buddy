import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BlockSeatsRequest, OccupiedSeat } from '@theatre-buddy/contracts';
import { useMemo } from 'react';
import { fetchLayout, seatingKeys } from '../../../../api/seating';
import { useShowLiveUpdates } from '../../../../realtime/useShowLiveUpdates';
import { buildSeatModel } from '../../../seat-map/model';
import {
  adminShowKeys,
  blockSeats,
  fetchAdminSeatMap,
  fetchAdminShow,
  fetchOccupancy,
  unblockSeats,
} from '../api';
import { monitorPrices } from './monitor-model';

/** While live updates are not flowing, seat states are polled this often. */
export const MONITOR_POLL_MS = 10_000;

/**
 * Everything the live seat monitor needs. The seat map is cached under the same query key as
 * the customer map, so `useShowLiveUpdates` patches it in place from the socket; the occupancy
 * details are keyed by the map's version, so every change refetches them.
 */
export function useSeatMonitor(showId: string) {
  const queryClient = useQueryClient();
  const live = useShowLiveUpdates(showId);
  const show = useQuery({
    queryKey: adminShowKeys.detail(showId),
    queryFn: ({ signal }) => fetchAdminShow(showId, { signal }),
  });
  const layoutId = show.data?.layoutId ?? null;
  const layout = useQuery({
    queryKey: seatingKeys.layout(layoutId ?? 'none'),
    queryFn: ({ signal }) => fetchLayout(layoutId!, { signal }),
    enabled: layoutId !== null,
    staleTime: Infinity,
  });
  const seatMap = useQuery({
    queryKey: seatingKeys.seatMap(showId),
    queryFn: ({ signal }) => fetchAdminSeatMap(showId, { signal }),
    enabled: layoutId !== null,
    refetchInterval: live === 'live' ? false : MONITOR_POLL_MS,
  });
  const version = seatMap.data?.version;
  const occupancy = useQuery({
    queryKey: adminShowKeys.occupancy(showId, version),
    queryFn: ({ signal }) => fetchOccupancy(showId, { signal }),
    enabled: version !== undefined,
    placeholderData: (previous) => previous,
  });

  const model = useMemo(
    () =>
      layout.data && show.data
        ? buildSeatModel(layout.data, seatMap.data, monitorPrices(show.data))
        : null,
    [layout.data, seatMap.data, show.data],
  );
  const inventory = useMemo(() => new Map(seatMap.data?.seats ?? []), [seatMap.data]);
  const occupied = useMemo(
    () => new Map<string, OccupiedSeat>((occupancy.data?.seats ?? []).map((s) => [s.seatId, s])),
    [occupancy.data],
  );

  const refresh = () => queryClient.invalidateQueries({ queryKey: seatingKeys.seatMap(showId) });
  const block = useMutation({
    mutationFn: (body: BlockSeatsRequest) => blockSeats(showId, body),
    // On a conflict too: the map should show the seats that were taken.
    onSettled: refresh,
  });
  const unblock = useMutation({
    mutationFn: (seatIds: string[]) => unblockSeats(showId, seatIds),
    onSuccess: refresh,
  });

  return { live, show, layout, seatMap, occupancy, model, inventory, occupied, block, unblock };
}
