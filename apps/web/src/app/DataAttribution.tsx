import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';

export const OSM_NOTICE = 'Cinema locations © OpenStreetMap contributors';
export const TMDB_NOTICE =
  'This product uses the TMDB API but is not endorsed or certified by TMDB.';
const TMDB_IMAGE_HOST = 'image.tmdb.org';

/** Catalog queries that can carry posters (seat maps and the like are never scanned). */
const POSTER_QUERIES = new Set(['events', 'event', 'venue', 'search']);

/** True when any cached catalog response carries a TMDB poster URL. */
function cacheHasTmdbData(queries: { queryKey: readonly unknown[]; state: { data: unknown } }[]) {
  return queries.some(({ queryKey, state }) => {
    if (state.data === undefined || !POSTER_QUERIES.has(String(queryKey[0]))) return false;
    try {
      return JSON.stringify(state.data).includes(TMDB_IMAGE_HOST);
    } catch {
      return false;
    }
  });
}

/**
 * Data-source credits required by the licences: OpenStreetMap (ODbL) for cinema locations,
 * and TMDB's notice whenever TMDB posters are on show. It watches the query cache instead of
 * fetching, so it adds no requests.
 */
export function DataAttribution() {
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback((onChange: () => void) => cache.subscribe(onChange), [cache]);
  const usesTmdb = useSyncExternalStore(subscribe, () => cacheHasTmdbData(cache.getAll()));

  return (
    <div className="flex flex-col gap-1 text-xs text-ink-muted">
      <p>
        <a
          href="https://www.openstreetmap.org/copyright"
          className="underline-offset-4 transition-colors hover:text-gold-soft hover:underline"
          rel="noreferrer"
          target="_blank"
        >
          {OSM_NOTICE}
        </a>
      </p>
      {usesTmdb && (
        <p>
          <a
            href="https://www.themoviedb.org/"
            className="underline-offset-4 transition-colors hover:text-gold-soft hover:underline"
            rel="noreferrer"
            target="_blank"
          >
            {TMDB_NOTICE}
          </a>
        </p>
      )}
    </div>
  );
}
