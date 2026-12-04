import type { Layout } from '@theatre-buddy/contracts';
import { useCallback, useMemo, useState } from 'react';
import type { MapSeat, SeatModel } from '../../../seat-map/model';
import { SeatMapView } from '../../../seat-map/SeatMapView';
import { Preview3D } from './Preview3D';

const NONE: ReadonlySet<string> = new Set();

interface Props {
  layout: Layout | null;
  model: SeatModel | null;
  /** Why there is no preview (the spec does not pass the contract yet). */
  unavailableReason: string | null;
  activeRow: string | null;
  onSelectRow: (label: string) => void;
}

/**
 * Live preview of the unsaved layout, drawn by the customer components: the 2D seat map and
 * the 3D view (loaded lazily, only when its tab is opened). Clicking a seat selects its row
 * in the editor.
 */
export function PreviewPanel({ layout, model, unavailableReason, activeRow, onSelectRow }: Props) {
  const [tab, setTab] = useState<'2d' | '3d'>('2d');
  const [hovered, setHovered] = useState<MapSeat | null>(null);
  const highlighted = useMemo(
    () =>
      model && activeRow
        ? new Set(model.seats.filter((s) => s.rowLabel === activeRow).map((s) => s.id))
        : NONE,
    [model, activeRow],
  );
  const onToggle = useCallback((seat: MapSeat) => onSelectRow(seat.rowLabel), [onSelectRow]);
  const onPick = useCallback(
    (seatId: string) => {
      const seat = model?.byId.get(seatId);
      if (seat) onSelectRow(seat.rowLabel);
    },
    [model, onSelectRow],
  );
  // A new key when the plan's extent changes, so the map re-fits the hall.
  const fitKey = model
    ? Object.values(model.bounds)
        .map((v) => v.toFixed(1))
        .join('|')
    : '';

  return (
    <section aria-labelledby="layout-preview-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="layout-preview-title" className="font-display text-xl font-bold">
          Preview
        </h2>
        <div role="tablist" aria-label="Preview mode" className="flex gap-1">
          {(['2d', '3d'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="tab"
              id={`layout-preview-tab-${mode}`}
              aria-selected={tab === mode}
              aria-controls="layout-preview-tabpanel"
              onClick={() => setTab(mode)}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${
                tab === mode ? 'bg-aisle text-house-950' : 'bg-house-800 text-projector-muted'
              }`}
            >
              {mode === '2d' ? '2D seat map' : '3D view'}
            </button>
          ))}
        </div>
      </div>
      <div
        id="layout-preview-tabpanel"
        role="tabpanel"
        aria-labelledby={`layout-preview-tab-${tab}`}
        className="rounded-lg bg-house-900 p-3"
      >
        {!layout || !model ? (
          <p className="py-16 text-center text-sm text-projector-muted">
            {unavailableReason ?? 'Nothing to preview yet.'}
          </p>
        ) : tab === '2d' ? (
          <>
            <SeatMapView
              key={fitKey}
              model={model}
              selected={NONE}
              highlighted={highlighted}
              onToggle={onToggle}
              onHover={setHovered}
            />
            <p aria-live="polite" className="mt-2 min-h-5 text-xs text-projector-muted">
              {hovered
                ? `${hovered.label} · ${hovered.categoryName} · view score ${hovered.viewScore} · ${hovered.distanceM.toFixed(1)} m from the screen${hovered.state === 'X' ? ' · not for sale' : ''}`
                : 'Select a seat to edit its row.'}
            </p>
          </>
        ) : (
          // The 3D preview keeps its original look: `theme-classic` restores the previous
          // design tokens for everything inside it (design-system/theme.css).
          <div className="theme-classic -m-3 rounded-lg bg-house-900 p-3">
            <Preview3D layout={layout} model={model} onPick={onPick} />
          </div>
        )}
      </div>
    </section>
  );
}
