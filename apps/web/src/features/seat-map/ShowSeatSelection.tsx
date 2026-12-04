import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MAX_SEATS_PER_BOOKING,
  type Recommendation,
  type SeatMap,
  type ShowDetail,
} from '@theatre-buddy/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { fetchLayout, fetchSeatMap, seatingKeys } from '../../api/seating';
import { Button } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { Skeleton } from '../../design-system/Skeleton';
import { QueryError } from '../../design-system/States';
import { buildSeatModel, PRICE_CLASS_GAP_M, type MapSeat } from './model';
import { PayBar, SelectionBar } from './PayBar';
import { readSeatCount, useSeatCount } from './seat-count';
import { SeatCountSheet } from './SeatCountSheet';
import { SeatInfo, seatsText, SelectionPanel } from './SelectionPanel';
import { GroupFinder } from '../group-seating/GroupFinder';
import { SeatLegend } from './SeatLegend';
import { SeatMapView } from './SeatMapView';
import { groupLabel, pruneUnavailable, summarize, toggleSeat } from './selection';
import { useShowLiveUpdates } from '../../realtime/useShowLiveUpdates';
import { HoldPanel } from '../reservation/HoldPanel';
import {
  clearPendingSelection,
  readPendingSelection,
  savePendingSelection,
} from '../reservation/storage';
import { useReservation } from '../reservation/useReservation';
import { prefetchSeatView } from '../seat-view-3d/loadCanvas';
import { SeatViewer } from '../seat-view-3d/SeatViewer';
import { useSeatViewParam } from '../seat-view-3d/useSeatViewParam';
import { ViewFromSeatButton } from '../seat-view-3d/ViewFromSeatButton';

/**
 * Seat states arrive live over Socket.IO (Phase 6). While the live connection is down, they
 * are refreshed on this interval instead, and always on tab focus.
 */
export const SEAT_MAP_REFRESH_MS = 15_000;

const EMPTY: ReadonlySet<string> = new Set();

/**
 * Seat selection for one show: the layout (cached forever), live seat states (pushed over
 * the socket, polled while it is down), the user's local selection, and reserving it.
 */
export function ShowSeatSelection({ show }: { show: ShowDetail & { layoutId: string } }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const live = useShowLiveUpdates(show.id);
  const reservation = useReservation(show.id);
  const holding = reservation.current !== null;
  const layout = useQuery({
    queryKey: seatingKeys.layout(show.layoutId),
    queryFn: ({ signal }) => fetchLayout(show.layoutId, { signal }),
    staleTime: Infinity,
  });
  const seatMap = useQuery({
    queryKey: seatingKeys.seatMap(show.id),
    queryFn: ({ signal }) => fetchSeatMap(show.id, { signal }),
    // Polling only while live updates are not flowing.
    refetchInterval: live === 'live' ? false : SEAT_MAP_REFRESH_MS,
    refetchOnWindowFocus: true,
  });

  const heldSeatIds = reservation.current?.hold.seatIds;
  const mine = useMemo(() => (heldSeatIds ? new Set(heldSeatIds) : EMPTY), [heldSeatIds]);
  const model = useMemo(
    () =>
      layout.data
        ? buildSeatModel(layout.data, seatMap.data, show.prices, mine, {
            priceClassGapM: PRICE_CLASS_GAP_M,
          })
        : null,
    [layout.data, seatMap.data, show.prices, mine],
  );

  // Back from signing in, the selection kept for the reservation is restored (seats taken
  // meanwhile are dropped by the pruning effect below, with a notice).
  const [selected, setSelected] = useState<string[]>(() => readPendingSelection(show.id));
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

  // "How many seats?": asked before the map unless the customer already answered in this tab,
  // is coming back to a kept selection, or opened a seat view link.
  const [seatCount, setSeatCount] = useSeatCount();
  const [sheetOpen, setSheetOpen] = useState(
    () =>
      readSeatCount() === null &&
      readPendingSelection(show.id).length === 0 &&
      !new URLSearchParams(location.search).has('view'),
  );
  const [groupSearch, setGroupSearch] = useState(0);
  const finderRef = useRef<HTMLDivElement>(null);
  const limitRef = useRef(seatCount ?? MAX_SEATS_PER_BOOKING);
  useEffect(() => {
    limitRef.current = seatCount ?? MAX_SEATS_PER_BOOKING;
  }, [seatCount]);
  if (holding && sheetOpen) setSheetOpen(false);

  // Selecting a seat with the pointer opens the view from it, at every screen size (beside
  // the map on wide screens, above it on narrow ones); when the 3D view is already open, any
  // newly selected seat is shown there.
  const pointerSelect = useRef(false);
  const showSeatRef = useRef<(seat: MapSeat, open: boolean) => void>(() => {});

  // When fresh states arrive, drop any selected seat that someone else has taken.
  useEffect(() => {
    if (!model || !seatMap.data || holding) return;
    const result = pruneUnavailable(selectedRef.current, model);
    if (result.lost.length > 0) {
      selectedRef.current = result.selected;
      setSelected(result.selected);
      setLost(result.lost);
    }
  }, [model, seatMap.data, holding]);

  // The kept selection was read into the initial state; forget it so it is used once.
  useEffect(() => clearPendingSelection(show.id), [show.id]);

  const holdingRef = useRef(holding);
  useEffect(() => {
    holdingRef.current = holding;
  }, [holding]);

  const onToggle = useCallback((seat: MapSeat) => {
    if (holdingRef.current) {
      setNotice('Your seats are reserved. Choose “Change seats” to pick different ones.');
      return;
    }
    const limit = limitRef.current;
    const result = toggleSeat(selectedRef.current, seat, limit);
    const byPointer = pointerSelect.current;
    pointerSelect.current = false;
    setNotice(
      result.ok
        ? null
        : result.reason === 'LIMIT' && limit < MAX_SEATS_PER_BOOKING
          ? `You asked for ${seatsText(limit)}. Change the number of seats to pick more.`
          : result.message,
    );
    if (result.ok) {
      const added = result.selected.length > selectedRef.current.length;
      selectedRef.current = result.selected; // rapid clicks see the latest selection
      setSelected(result.selected);
      setLost([]);
      if (added) showSeatRef.current(seat, byPointer);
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
  const { label: viewLabel, open: openSeatView } = seatView;
  useEffect(() => {
    showSeatRef.current = (seat, byPointer) => {
      if (viewLabel) {
        if (viewLabel !== seat.label) onViewSeatChange(seat);
      } else if (byPointer) {
        setActiveId(seat.id);
        openSeatView(seat.label);
      }
    };
  }, [viewLabel, openSeatView, onViewSeatChange]);

  const onChooseCount = useCallback(
    (count: number, together: boolean) => {
      setSeatCount(count);
      setSheetOpen(false);
      if (together) {
        setGroupSearch((n) => n + 1);
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        requestAnimationFrame(() =>
          finderRef.current?.scrollIntoView?.({
            block: 'nearest',
            behavior: reduce ? 'auto' : 'smooth',
          }),
        );
      }
    },
    [setSeatCount],
  );

  const selectedSet = useMemo(() => (holding ? EMPTY : new Set(selected)), [selected, holding]);
  const summary = useMemo(() => (model ? summarize(selected, model) : null), [selected, model]);
  const heldSummary = useMemo(
    () => (model && heldSeatIds ? summarize(heldSeatIds, model) : null),
    [heldSeatIds, model],
  );
  const [reserveError, setReserveError] = useState<string | null>(null);

  const onReserve = useCallback(async () => {
    const seatIds = selectedRef.current;
    if (seatIds.length === 0) return;
    setReserveError(null);
    const outcome = await reservation.reserve(seatIds);
    if (outcome.kind === 'sign-in') {
      // Keep the selection across the sign-in round trip (sessionStorage, this tab only).
      savePendingSelection(show.id, seatIds);
      const next = encodeURIComponent(location.pathname + location.search);
      await navigate(`/login?next=${next}`);
    } else if (outcome.kind === 'conflict') {
      // Mark the taken seats at once and keep the rest of the selection; a refetch follows.
      const taken = new Set(outcome.seatIds);
      queryClient.setQueryData<SeatMap>(seatingKeys.seatMap(show.id), (map) =>
        map
          ? { ...map, seats: map.seats.map(([id, state]) => [id, taken.has(id) ? 'H' : state]) }
          : map,
      );
      const kept = seatIds.filter((id) => !taken.has(id));
      selectedRef.current = kept;
      setSelected(kept);
      setLost(outcome.seatIds.map((id) => model?.byId.get(id)?.label ?? id));
      if (outcome.seatIds.length === 0) {
        setReserveError('Those seats are being reserved by someone else right now. Try again.');
      }
    } else if (outcome.kind === 'error') {
      setReserveError(outcome.message);
    } else {
      selectedRef.current = [];
      setSelected([]);
      setLost([]);
      setNotice(null);
    }
  }, [reservation, show.id, location, navigate, queryClient, model]);

  const onChangeSeats = useCallback(async () => {
    try {
      const seatIds = await reservation.release();
      // Keep the released seats selected, so changing one seat is one click.
      selectedRef.current = seatIds;
      setSelected(seatIds);
      setNotice(null);
    } catch {
      // The panel shows the error.
    }
  }, [reservation]);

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

  const viewerOpen = Boolean(seatView.label && layout.data);
  const count = seatCount;

  return (
    <div className="flex flex-col gap-4">
      {live === 'paused' && (
        <p
          role="status"
          className="flex items-center gap-2 self-start rounded-sm border border-line px-3 py-1.5 font-ui text-xs text-ink-muted"
        >
          <span aria-hidden="true" className="size-1.5 rounded-full bg-gold" />
          Live updates paused. Seat states refresh every {SEAT_MAP_REFRESH_MS / 1000} seconds.
        </p>
      )}
      {reservation.expired && !holding && (
        <InlineAlert
          tone="danger"
          title="Your reservation expired"
          action={
            <Button variant="secondary" onClick={reservation.dismissExpired}>
              OK
            </Button>
          }
        >
          The seats were released. Select seats and reserve them again.
        </InlineAlert>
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

      {/* With the 3D view open the stage takes the full width (map and view side by side on
          wide screens) and the selection panels move below it. */}
      <div className={`grid gap-6 ${viewerOpen ? '' : 'lg:grid-cols-[minmax(0,1fr)_21rem]'}`}>
        {/* The stage: the auditorium box with the seat map and the 3D view. Its padding and
            the grids inside are unchanged, so the 3D view keeps exactly the same size. */}
        <div className="focus-on-dark flex min-w-0 flex-col gap-4 rounded-lg bg-stage p-3 text-bone ring-1 ring-stage-line shadow-[0_40px_120px_-60px_rgb(197_160_89/0.25)] sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-display text-3xl font-light text-bone">Choose your seats</h2>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              disabled={holding}
              aria-label={
                count ? `Number of seats: ${count}. Change` : 'Choose the number of seats'
              }
              className="group flex min-h-11 items-center gap-3 rounded-md border border-stage-line px-4 font-ui text-sm text-bone transition-colors duration-200 hover:border-gold disabled:opacity-50"
            >
              <span className="font-medium">{count ? seatsText(count) : 'How many seats?'}</span>
              <span aria-hidden="true" className="h-4 w-px bg-stage-line" />
              <span className="text-gold transition-colors group-hover:text-gold-soft">Change</span>
            </button>
          </div>

          <div className={`grid gap-4 ${viewerOpen ? 'xl:grid-cols-2' : ''}`}>
            {viewerOpen && layout.data && seatView.label && (
              // `theme-classic` keeps the 3D view exactly as it was before the Lumina redesign:
              // it restores the previous design tokens, fonts and text styles inside it.
              <div className="theme-classic focus-on-dark min-w-0 text-bone xl:order-last">
                <SeatViewer
                  layout={layout.data}
                  model={model}
                  label={seatView.label}
                  selected={selectedSet}
                  notice={notice}
                  onChangeSeat={onViewSeatChange}
                  onToggleSelect={onToggle}
                  onClose={seatView.close}
                  posterUrl={show.event.posterUrl ?? null}
                  filmTitle={show.event.title}
                />
              </div>
            )}
            <div
              className={`flex min-w-0 flex-col gap-2 ${viewerOpen ? 'xl:sticky xl:top-[7.5rem] xl:self-start' : ''}`}
              onPointerDownCapture={() => {
                pointerSelect.current = true;
              }}
              onKeyDownCapture={() => {
                pointerSelect.current = false;
              }}
            >
              <SeatMapView
                key={show.layoutId}
                model={model}
                highlighted={highlighted}
                selected={selectedSet}
                onToggle={onToggle}
                onHover={setHovered}
                onFocusSeat={onFocusSeat}
                revealSeatId={viewed?.id ?? null}
                priceHeadings
              />
              <p
                role="status"
                aria-live="polite"
                className={`min-h-5 text-sm text-bone ${notice ? 'border-l border-gold pl-3' : ''}`}
              >
                {notice}
              </p>
            </div>
          </div>
          <SeatLegend prices={show.prices} />
        </div>

        <div
          className={`flex flex-col gap-4 lg:self-start ${viewerOpen ? 'lg:grid lg:grid-cols-2 lg:items-start' : ''}`}
        >
          <aside
            aria-label="Your selection"
            className="flex flex-col gap-5 rounded-lg border border-line bg-paper p-6"
          >
            <h2 className="font-display text-2xl font-light">Your selection</h2>
            {reservation.current && heldSummary ? (
              <div>
                <p className="font-medium text-gold-soft">Your seats are reserved</p>
                <p className="mt-1 text-sm text-ink-muted">
                  {heldSummary.groups.map(groupLabel).join(', ')}. Complete your booking from the
                  bar at the bottom of the page.
                </p>
              </div>
            ) : (
              <SelectionPanel
                summary={summary}
                target={count}
                onClear={() => {
                  selectedRef.current = [];
                  setSelected([]);
                  setNotice(null);
                  setReserveError(null);
                }}
              />
            )}
            <div className="border-t border-line pt-5">
              <ViewFromSeatButton
                seat={entrySeat}
                open={viewed !== null && viewed.id === entrySeat?.id}
                onOpen={(seat) =>
                  seatView.label ? onViewSeatChange(seat) : seatView.open(seat.label)
                }
              />
            </div>
            <div className="hidden border-t border-line pt-5 lg:block">
              <SeatInfo seat={hovered} />
            </div>
          </aside>
          <div ref={finderRef} className="scroll-mt-24 rounded-lg border border-line bg-paper p-6">
            <GroupFinder
              showId={show.id}
              seatMapVersion={seatMap.data?.version}
              onHighlight={onHighlight}
              onChoose={onChooseSuggestion}
              size={count ?? undefined}
              onSizeChange={setSeatCount}
              searchRequest={groupSearch}
            />
          </div>
        </div>
      </div>

      {reservation.current && heldSummary ? (
        <PayBar>
          <HoldPanel
            timedHold={reservation.current}
            timeZone={show.venue.timezone}
            seatSummary={`${seatsText(heldSummary.seats.length)}: ${heldSummary.groups.map(groupLabel).join(', ')}`}
            total={heldSummary.total}
            expiringSoon={reservation.expiringSoon}
            onExtend={reservation.extend}
            extending={reservation.extending}
            extendError={reservation.extendError}
            onChangeSeats={() => void onChangeSeats()}
            releasing={reservation.releasing}
            releaseError={reservation.releaseError}
          />
        </PayBar>
      ) : summary.seats.length > 0 ? (
        <PayBar>
          <SelectionBar
            summary={summary}
            target={count}
            busy={reservation.reserving || reservation.loading}
            reserving={reservation.reserving}
            error={reserveError}
            onPay={() => void onReserve()}
          />
        </PayBar>
      ) : null}

      {sheetOpen && (
        <SeatCountSheet
          initial={count ?? 2}
          onChoose={onChooseCount}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </div>
  );
}
