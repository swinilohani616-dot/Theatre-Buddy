import { useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { ApiError } from '../../../../api/client';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { Skeleton } from '../../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../../design-system/States';
import { formatDateTime } from '../../../../lib/format';
import type { MapSeat, SeatModel } from '../../../seat-map/model';
import { SeatMapView } from '../../../seat-map/SeatMapView';
import { PageHeader } from '../ui/PageHeader';
import { BlockSeatsForm } from './BlockSeatsForm';
import { blockableSplit, inspectSeat } from './monitor-model';
import { OccupancySummary } from './OccupancySummary';
import { SeatDetails } from './SeatDetails';
import { useSeatMonitor } from './useSeatMonitor';

const EMPTY: ReadonlySet<string> = new Set();

/** Explains a failed block: which seats someone holds or has booked. */
function blockErrorText(error: unknown, model: SeatModel | null): string {
  if (error instanceof ApiError && error.code === 'SEAT_UNAVAILABLE') {
    const ids = Array.isArray(error.meta.unavailableSeatIds)
      ? (error.meta.unavailableSeatIds as string[])
      : [];
    const labels = ids.map((id) => model?.byId.get(id)?.label ?? id);
    return labels.length > 0
      ? `${labels.join(', ')} ${labels.length === 1 ? 'is' : 'are'} held or booked by a customer and cannot be blocked.`
      : 'Some seats are being reserved right now. Try again.';
  }
  return error instanceof ApiError ? error.message : 'The seats could not be changed.';
}

/** /admin/shows/:showId/seats: the live seat map with holders, bookings and seat blocking. */
export function SeatMonitorPage() {
  const { showId = '' } = useParams();
  const monitor = useSeatMonitor(showId);
  const { show, layout, seatMap, occupancy, model, inventory, occupied } = monitor;
  const [selected, setSelected] = useState<string[]>([]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const onToggle = useCallback(
    (seat: MapSeat) => {
      setFocusedId(seat.id);
      if (!inventory.has(seat.id)) return; // not for sale in this layout: nothing to block
      setSelected((current) =>
        current.includes(seat.id) ? current.filter((id) => id !== seat.id) : [...current, seat.id],
      );
    },
    [inventory],
  );
  const selectedSet = useMemo(() => (selected.length ? new Set(selected) : EMPTY), [selected]);
  const split = blockableSplit(selected, (id) => inventory.get(id));
  const back = { to: `/admin/shows/${showId}`, label: 'Show' };

  if (show.isError || layout.isError || (seatMap.isError && !seatMap.data)) {
    const error = show.error ?? layout.error ?? seatMap.error;
    return (
      <section className="flex flex-col gap-6">
        <PageHeader title="Seat monitor" back={back} />
        <QueryError
          error={error}
          onRetry={() => {
            void show.refetch();
            void layout.refetch();
            void seatMap.refetch();
          }}
        />
      </section>
    );
  }
  if (show.data && show.data.layoutId === null) {
    return (
      <section className="flex flex-col gap-6">
        <PageHeader title="Seat monitor" back={back} />
        <EmptyState title="This hall has no seat layout yet">
          Publish a layout for the hall to see and block seats.
        </EmptyState>
      </section>
    );
  }
  if (!show.data || !model) {
    return (
      <section aria-label="Loading the seat map" className="flex flex-col gap-4">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-[60dvh] w-full" />
      </section>
    );
  }

  const tz = show.data.venue.timezone;
  const focused = focusedId ? model.byId.get(focusedId) : undefined;
  const busy = monitor.block.isPending || monitor.unblock.isPending;
  const failure = monitor.block.error ?? monitor.unblock.error;
  const done = (count: number, verb: string) => {
    setSelected([]);
    setMessage(`${count} ${count === 1 ? 'seat' : 'seats'} ${verb}.`);
  };

  return (
    <section className="flex flex-col gap-6">
      <PageHeader title={`Seats: ${show.data.event.title}`} back={back}>
        <p className="flex flex-wrap items-center gap-3 text-projector-muted">
          <span>{formatDateTime(show.data.startsAt, tz)}</span>
          <span>
            {show.data.venue.name}, {show.data.hall.name}
          </span>
          <span
            role="status"
            className={`rounded-full border px-3 py-0.5 text-xs ${
              monitor.live === 'live' ? 'border-success/70 text-success' : 'border-house-600'
            }`}
          >
            {monitor.live === 'live'
              ? 'Live'
              : monitor.live === 'paused'
                ? 'Live updates paused'
                : 'Connecting…'}
          </span>
        </p>
      </PageHeader>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-3">
          <SeatMapView
            key={show.data.layoutId ?? 'none'}
            model={model}
            selected={selectedSet}
            highlighted={EMPTY}
            onToggle={onToggle}
            onHover={() => undefined}
            onFocusSeat={(seat) => setFocusedId(seat.id)}
            inspectAll
          />
          <p className="text-xs text-projector-muted">
            Outlined: available · hatched: held · dark: booked · dark with ×: blocked or not for
            sale · amber: selected.
          </p>
        </div>
        <aside
          aria-label="Seat details"
          className="flex flex-col gap-5 rounded-lg bg-house-900 p-5 lg:self-start"
        >
          {occupancy.data ? (
            <OccupancySummary occupancy={occupancy.data} />
          ) : occupancy.isError ? (
            <QueryError error={occupancy.error} onRetry={() => void occupancy.refetch()} />
          ) : (
            <Skeleton className="h-16 w-full" />
          )}
          <SeatDetails
            inspection={focused ? inspectSeat(focused, inventory.has(focused.id), occupied) : null}
            timezone={tz}
          />
          {message && <InlineAlert tone="success" title={message} />}
          {failure && <InlineAlert tone="danger" title={blockErrorText(failure, model)} />}
          {show.data.canManage && selected.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-house-800 pt-4">
              <p className="text-sm">
                {selected.length} selected
                {split.other.length > 0 &&
                  ` (${split.other.length} held or booked, cannot be changed)`}
              </p>
              <BlockSeatsForm
                blockable={split.blockable.length}
                unblockable={split.unblockable.length}
                busy={busy}
                onClear={() => setSelected([])}
                onBlock={(reason, note) => {
                  setMessage(null);
                  monitor.unblock.reset();
                  monitor.block.mutate(
                    { seatIds: split.blockable, reason, ...(note && { note }) },
                    { onSuccess: (r) => done(r.changedSeatIds.length, 'blocked') },
                  );
                }}
                onUnblock={() => {
                  setMessage(null);
                  monitor.block.reset();
                  monitor.unblock.mutate(split.unblockable, {
                    onSuccess: (r) => done(r.changedSeatIds.length, 'unblocked'),
                  });
                }}
              />
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
