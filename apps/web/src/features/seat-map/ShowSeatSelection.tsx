import { useQuery } from '@tanstack/react-query';
import type { Recommendation, ShowDetail } from '@theatre-buddy/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchLayout, fetchSeatMap, seatingKeys } from '../../api/seating';
import { InlineAlert } from '../../design-system/InlineAlert';
import { Skeleton } from '../../design-system/Skeleton';
import { QueryError } from '../../design-system/States';
import { buildSeatModel, type MapSeat } from './model';
import { SeatInfo, SelectionPanel } from './SelectionPanel';
import { GroupFinder } from '../group-seating/GroupFinder';
import { SeatLegend } from './SeatLegend';
import { SeatMapView } from './SeatMapView';
import { pruneUnavailable, summarize, toggleSeat } from './selection';
import { prefetchSeatView } from '../seat-view-3d/loadCanvas';
import { SeatViewer } from '../seat-view-3d/SeatViewer';
import { useSeatViewParam } from '../seat-view-3d/useSeatViewParam';
import { ViewFromSeatButton } from '../seat-view-3d/ViewFromSeatButton';

/** Until live updates arrive (Phase 6), seat states are refreshed on this interval and on focus. */
export const SEAT_MAP_REFRESH_MS = 15_000;

const EMPTY: ReadonlySet<string> = new Set();

/**
 * Seat selection for one show: the layout (cached forever), live seat states (polled),
 * the user's local selection, and its summary.
 */
export function ShowSeatSelection({ show }: { show: ShowDetail & { layoutId: string } }) {
  const layout = useQuery({
    queryKey: seatingKeys.layout(show.layoutId),
    queryFn: ({ signal }) => fetchLayout(show.layoutId, { signal }),
    staleTime: Infinity,
  });
  const seatMap = useQuery({
    queryKey: seatingKeys.seatMap(show.id),
    queryFn: ({ signal }) => fetchSeatMap(show.id, { signal }),
    refetchInterval: SEAT_MAP_REFRESH_MS,
    refetchOnWindowFocus: true,
  });

  const model = useMemo(
    () => (layout.data ? buildSeatModel(layout.data, seatMap.data, show.prices) : null),
    [layout.data, seatMap.data, show.prices],
  );

  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [lost, setLost] = useState<string[]>([]);
  const [hovered, setHovered] = useState<MapSeat | null>(null);
  const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(EMPTY);
  // The 3D seat view (?view=B7) and the seat last clicked or moved to on the map.
  const seatView = useSeatViewParam();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [lastViewedId, setLastViewedId] = useState<string | null>(null);
  // Read by the stable onToggle callback, so memoised seats don't re-render on every click.
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // When fresh states arrive, drop any selected seat that someone else has taken.
  useEffect(() => {
    if (!model || !seatMap.data) return;
    const result = pruneUnavailable(selectedRef.current, model);
    if (result.lost.length > 0) {
      selectedRef.current = result.selected;
      setSelected(result.selected);
      setLost(result.lost);
    }
  }, [model, seatMap.data]);

  const onToggle = useCallback((seat: MapSeat) => {
    const result = toggleSeat(selectedRef.current, seat);
    setNotice(result.ok ? null : result.message);
    if (result.ok) {
      selectedRef.current = result.selected; // rapid clicks see the latest selection
      setSelected(result.selected);
      setLost([]);
    }
  }, []);

  /** Selects a group suggestion, skipping any seat taken since the search. */
  const onChooseSuggestion = useCallback(
    (rec: Recommendation) => {
      if (!model) return;
      const free = rec.seatIds.filter((id) => model.byId.get(id)?.state === 'A');
      const taken = rec.seatIds
        .filter((id) => !free.includes(id))
        .map((id) => model.byId.get(id)?.label ?? id);
      selectedRef.current = free;
      setSelected(free);
      setLost(taken);
      setNotice(null);
      setHighlighted(EMPTY);
    },
    [model],
  );
  const onHighlight = useCallback(
    (ids: string[]) => setHighlighted(ids.length ? new Set(ids) : EMPTY),
    [],
  );

  useEffect(() => {
    if (model) prefetchSeatView();
  }, [model]);
  const { change: changeViewSeat } = seatView;
  const onViewSeatChange = useCallback(
    (seat: MapSeat) => {
      setActiveId(seat.id);
      changeViewSeat(seat.label);
    },
    [changeViewSeat],
  );
  const onFocusSeat = useCallback((seat: MapSeat) => setActiveId(seat.id), []);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const summary = useMemo(() => (model ? summarize(selected, model) : null), [selected, model]);

  if (layout.isError)
    return <QueryError error={layout.error} onRetry={() => void layout.refetch()} />;
  if (seatMap.isError && !seatMap.data)
    return <QueryError error={seatMap.error} onRetry={() => void seatMap.refetch()} />;
  if (!model || !summary || seatMap.isPending) {
    return (
      <div aria-label="Loading the seat map">
        <Skeleton className="h-[min(70dvh,640px)] w-full" />
      </div>
    );
  }

  const viewed = seatView.label
    ? (model.seats.find((s) => s.label === seatView.label) ?? null)
    : null;
  // The seat viewed in 3D becomes the map's active seat, so it is still offered after closing.
  if (viewed && viewed.id !== activeId && viewed.id !== lastViewedId) {
    setLastViewedId(viewed.id);
    setActiveId(viewed.id);
  }
  const lastSelected = selected[selected.length - 1];
  const entrySeat =
    (activeId && model.byId.get(activeId)) ||
    viewed ||
    (lastSelected && model.byId.get(lastSelected)) ||
    null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex flex-col gap-4">
        {seatView.label && layout.data && (
          <SeatViewer
            layout={layout.data}
            model={model}
            label={seatView.label}
            selected={selectedSet}
            notice={notice}
            onChangeSeat={onViewSeatChange}
            onToggleSelect={onToggle}
            onClose={seatView.close}
          />
        )}
        {lost.length > 0 && (
          <InlineAlert
            tone="danger"
            title={`${lost.join(', ')} ${lost.length === 1 ? 'was' : 'were'} just taken`}
          >
            Someone else is booking {lost.length === 1 ? 'that seat' : 'those seats'}. Pick another
            seat nearby.
          </InlineAlert>
        )}
        <SeatMapView
          key={show.layoutId}
          model={model}
          highlighted={highlighted}
          selected={selectedSet}
          onToggle={onToggle}
          onHover={setHovered}
          onFocusSeat={onFocusSeat}
          revealSeatId={viewed?.id ?? null}
        />
        <p role="status" aria-live="polite" className="min-h-5 text-sm text-danger">
          {notice}
        </p>
        <SeatLegend prices={show.prices} />
      </div>

      <div className="flex flex-col gap-4 lg:self-start">
        <div className="rounded-lg bg-house-900 p-5">
          <GroupFinder
            showId={show.id}
            seatMapVersion={seatMap.data?.version}
            onHighlight={onHighlight}
            onChoose={onChooseSuggestion}
          />
        </div>
        <aside
          aria-label="Your selection"
          className="sticky bottom-0 z-10 flex flex-col gap-5 rounded-t-[var(--radius-sheet)] border-t border-house-800 bg-house-900 p-5 lg:static lg:self-start lg:rounded-lg lg:border-t-0"
        >
          <SelectionPanel
            summary={summary}
            onClear={() => {
              selectedRef.current = [];
              setSelected([]);
              setNotice(null);
            }}
          />
          <div className="border-t border-house-800 pt-4">
            <ViewFromSeatButton
              seat={entrySeat}
              open={viewed !== null && viewed.id === entrySeat?.id}
              onOpen={(seat) =>
                seatView.label ? onViewSeatChange(seat) : seatView.open(seat.label)
              }
            />
          </div>
          <div className="hidden border-t border-house-800 pt-4 lg:block">
            <SeatInfo seat={hovered} />
          </div>
        </aside>
      </div>
    </div>
  );
}
