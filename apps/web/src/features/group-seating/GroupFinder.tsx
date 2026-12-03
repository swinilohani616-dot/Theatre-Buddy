import { useMutation } from '@tanstack/react-query';
import {
  formatMoney,
  MAX_SEATS_PER_BOOKING,
  type GroupPreference,
  type Recommendation,
} from '@theatre-buddy/contracts';
import { useState } from 'react';
import { fetchGroupRecommendations } from '../../api/seating';
import { ApiError } from '../../api/client';
import { Button } from '../../design-system/Button';
import { Chip } from '../../design-system/Chip';
import { InlineAlert } from '../../design-system/InlineAlert';

const PREFERENCES: { value: GroupPreference; label: string }[] = [
  { value: 'BEST_VIEW', label: 'Best view' },
  { value: 'BALANCED', label: 'Balanced' },
  { value: 'LOWEST_PRICE', label: 'Lowest price' },
];

/** "G9–G13, H10–H11" */
export function blocksText(rec: Recommendation): string {
  return rec.blocks
    .map((b) => (b.fromLabel === b.toLabel ? b.fromLabel : `${b.fromLabel}–${b.toLabel}`))
    .join(', ');
}

interface GroupFinderProps {
  showId: string;
  /** Current seat-map version, to notice when suggestions are out of date. */
  seatMapVersion: number | undefined;
  onHighlight: (seatIds: string[]) => void;
  onChoose: (recommendation: Recommendation) => void;
}

/**
 * "Find seats together" (docs/06): group size and a preference in, ranked suggestions out.
 * Hovering or focusing a suggestion highlights it on the map; choosing it selects the seats.
 */
export function GroupFinder({ showId, seatMapVersion, onHighlight, onChoose }: GroupFinderProps) {
  const [size, setSize] = useState(2);
  const [preference, setPreference] = useState<GroupPreference>('BALANCED');
  const search = useMutation({
    mutationFn: () => fetchGroupRecommendations(showId, { groupSize: size, preference, limit: 5 }),
    onSuccess: () => onHighlight([]),
  });

  const result = search.data;
  const stale =
    result !== undefined &&
    seatMapVersion !== undefined &&
    seatMapVersion > result.availabilityVersion;

  return (
    <section aria-labelledby="group-finder-title" className="flex flex-col gap-4">
      <h3 id="group-finder-title" className="font-semibold">
        Find seats together
      </h3>

      <div className="flex items-center gap-3">
        <span id="group-size-label" className="text-sm text-projector-muted">
          People
        </span>
        <div role="group" aria-labelledby="group-size-label" className="flex items-center gap-2">
          <Button
            variant="secondary"
            aria-label="Fewer people"
            className="size-9 px-0"
            disabled={size <= 1}
            onClick={() => setSize((n) => n - 1)}
          >
            −
          </Button>
          <span aria-live="polite" className="tabular w-6 text-center text-lg font-semibold">
            {size}
          </span>
          <Button
            variant="secondary"
            aria-label="More people"
            className="size-9 px-0"
            disabled={size >= MAX_SEATS_PER_BOOKING}
            onClick={() => setSize((n) => n + 1)}
          >
            +
          </Button>
        </div>
      </div>

      <div role="group" aria-label="What matters most" className="flex flex-wrap gap-2">
        {PREFERENCES.map((p) => (
          <Chip
            key={p.value}
            selected={preference === p.value}
            onClick={() => setPreference(p.value)}
          >
            {p.label}
          </Chip>
        ))}
      </div>

      <Button onClick={() => search.mutate()} disabled={search.isPending}>
        {search.isPending
          ? 'Finding seats…'
          : size === 1
            ? 'Find a seat'
            : `Find ${size} seats together`}
      </Button>

      {search.isError && (
        <InlineAlert tone="danger" title="Suggestions couldn't be loaded">
          {search.error instanceof ApiError && search.error.code === 'SHOW_NOT_ON_SALE'
            ? 'Tickets for this show are no longer on sale.'
            : 'Try again in a moment.'}
        </InlineAlert>
      )}

      {result && stale && (
        <p className="text-sm text-projector-muted">
          Seats have changed since this search.{' '}
          <button type="button" className="text-aisle underline" onClick={() => search.mutate()}>
            Search again
          </button>
        </p>
      )}

      {result && result.recommendations.length === 0 && (
        <p className="text-sm text-projector-muted">
          No seats fit a group of {size} right now. Try a smaller group or another show time.
        </p>
      )}

      {result && result.recommendations.length > 0 && (
        <ol
          aria-label="Suggested seats"
          className="flex flex-col gap-2"
          onMouseLeave={() => onHighlight([])}
        >
          {result.fallbackUsed && (
            <li className="text-sm text-projector-muted">
              No row has {size} seats side by side. These are the closest options.
            </li>
          )}
          {result.recommendations.map((rec) => (
            <li
              key={rec.seatIds.join()}
              className="rounded-md border border-house-600 p-3 hover:border-aisle focus-within:border-aisle"
              onMouseEnter={() => onHighlight(rec.seatIds)}
              onFocus={() => onHighlight(rec.seatIds)}
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-semibold">{blocksText(rec)}</p>
                <p className="tabular text-sm">{formatMoney(rec.total)}</p>
              </div>
              <p className="mt-1 text-sm text-projector-muted">{rec.reasons.join(', ')}</p>
              <Button
                variant="ghost"
                className="mt-2 -ml-2 px-2 py-1"
                aria-label={`Choose ${blocksText(rec)}`}
                onClick={() => onChoose(rec)}
              >
                Choose these seats
              </Button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
