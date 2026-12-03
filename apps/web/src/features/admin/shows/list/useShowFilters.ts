import {
  SHOW_STATUSES,
  type AdminShowsQueryInput,
  type ShowStatus,
} from '@theatre-buddy/contracts';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

export interface ShowFilters {
  venueId: string;
  hallId: string;
  eventId: string;
  date: string;
  status: ShowStatus | '';
}

const KEYS = ['venueId', 'hallId', 'eventId', 'date', 'status'] as const;

/** Reads the list filters from the URL (so they survive reloads and can be shared). */
export function filtersFromParams(params: URLSearchParams): ShowFilters {
  const status = params.get('status') ?? '';
  return {
    venueId: params.get('venueId') ?? '',
    hallId: params.get('hallId') ?? '',
    eventId: params.get('eventId') ?? '',
    date: params.get('date') ?? '',
    status: (SHOW_STATUSES as readonly string[]).includes(status) ? (status as ShowStatus) : '',
  };
}

/** The API query for the filters: empty values are left out. */
export function toShowsQuery(filters: ShowFilters): AdminShowsQueryInput {
  const query: AdminShowsQueryInput = {};
  if (filters.venueId) query.venueId = filters.venueId;
  if (filters.hallId) query.hallId = filters.hallId;
  if (filters.eventId) query.eventId = filters.eventId;
  if (filters.date) query.date = filters.date;
  if (filters.status) query.status = filters.status;
  return query;
}

export function useShowFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const update = useCallback(
    (change: Partial<ShowFilters>) => {
      const next = { ...filters, ...change };
      // A hall belongs to one theatre: changing the theatre clears it.
      if (change.venueId !== undefined && change.venueId !== filters.venueId) next.hallId = '';
      const search = new URLSearchParams();
      for (const key of KEYS) if (next[key]) search.set(key, next[key]);
      setParams(search, { replace: true });
    },
    [filters, setParams],
  );
  return { filters, update };
}
