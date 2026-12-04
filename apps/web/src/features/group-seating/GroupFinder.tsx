import { useMutation } from '@tanstack/react-query';
import {
  formatMoney,
  MAX_SEATS_PER_BOOKING,
  type GroupPreference,
  type Recommendation,
} from '@theatre-buddy/contracts';
import { useEffect, useRef, useState } from 'react';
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
  /** Group size, when the page owns it (the "How many seats?" answer). */
  size?: number;
  onSizeChange?: (size: number) => void;
  /** Changing this number runs a search, e.g. "Find the best 4 seats together" in the sheet. */
  searchRequest?: number;
}

/**
 * "Find seats together" (docs/06): group size and a preference in, ranked suggestions out.
 * Hovering or focusing a suggestion highlights it on the map; choosing it selects the seats.
 */
export function GroupFinder({
  showId,
  seatMapVersion,
  onHighlight,
  onChoose,
  size: controlledSize,
  onSizeChange,
  searchRequest = 0,
}: GroupFinderProps) {
  const [ownSize, setOwnSize] = useState(2);
  const size = controlledSize ?? ownSize;
  const setSize = (update: (n: number) => number) => {
    const next = update(size);
    setOwnSize(next);
    onSizeChange?.(next);
  };
  const [preference, setPreference] = useState<GroupPreference>('BALANCED');
  const search = useMutation({
    mutationFn: () => fetchGroupRecommendations(showId, { groupSize: size, preference, limit: 5 }),
    onSuccess: () => onHighlight([]),
  });

  // A search asked for from outside (the seat-count sheet) runs once per request.
  const handled = useRef(searchRequest);
  const { mutate } = search;
  useEffect(() => {
    if (searchRequest === handled.current) return;
    handled.current = searchRequest;
    mutate();
  }, [searchRequest, mutate]);

  const result = search.data;
  const stale =
    result !== undefined &&
    seatMapVersion !== undefined &&
    seatMapVersion > result.availabilityVersion;

  return (
    <section aria-labelledby="group-finder-title" className="flex flex-col gap-4">
      <div>
        <h3 id="group-finder-title" className="font-display text-2xl font-light">
          Find seats together
        </h3>
        <p className="mt-1 text-sm text-ink-muted">
          Say what matters most and we suggest the best free seats for your group.
        </p>
      </div>

      <div className="flex items-center gap-3">
        <span id="group-size-label" className="text-sm text-ink-muted">
          People
        </span>
        <div role="group" aria-labelledby="group-size-label" className="flex items-center gap-2">
          <Button
            variant="secondary"
            aria-label="Fewer people"
            className="size-11 px-0 sm:size-9"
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
            className="size-11 px-0 sm:size-9"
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
        <p className="text-sm text-ink-muted">
          Seats have changed since this search.{' '}
          <button
            type="button"
            className="text-signal-text underline"
            onClick={() => search.mutate()}
          >
            Search again
          </button>
        </p>
      )}

      {result && result.recommendations.length === 0 && (
        <p className="text-sm text-ink-muted">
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
            <li className="text-sm text-ink-muted">
              No row has {size} seats side by side. These are the closest options.
            </li>
          )}
          {result.recommendations.map((rec) => (
            <li
              key={rec.seatIds.join()}
              className="rounded-md border border-line bg-paper p-3 hover:border-gold/60 focus-within:border-gold"
              onMouseEnter={() => onHighlight(rec.seatIds)}
              onFocus={() => onHighlight(rec.seatIds)}
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-semibold">{blocksText(rec)}</p>
                <p className="tabular text-sm font-semibold">{formatMoney(rec.total)}</p>
              </div>
              <p className="mt-1 text-sm text-ink-muted">{rec.reasons.join(', ')}</p>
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
