import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { catalogKeys, fetchSearch } from '../../api/catalog';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { PAGE, PosterCard, TheatreCard } from './components';
import { useCity } from './useCity';

export function SearchPage() {
  const [params] = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  const { city, isLoading: cityLoading } = useCity();
  const query = useQuery({
    queryKey: catalogKeys.search(q, city?.id),
    queryFn: ({ signal }) => fetchSearch(q, city?.id, { signal }),
    enabled: q.length > 0 && !cityLoading,
  });
  const count = query.data ? query.data.events.length + query.data.venues.length : 0;

  return (
    <div className={`${PAGE} py-8 sm:py-10`}>
      <title>{q ? `“${q}” – Theatre Buddy` : 'Search – Theatre Buddy'}</title>
      <h1 className="font-display text-5xl font-light tracking-[-0.015em] sm:text-6xl">
        {q ? `Results for “${q}”` : 'Search'}
      </h1>
      <p className="mt-2 text-ink-muted" aria-live="polite">
        {query.isSuccess
          ? `${count} ${count === 1 ? 'result' : 'results'}${city ? ` in ${city.name}` : ''}`
          : city
            ? `In ${city.name}`
            : ''}
      </p>

      <div className="mt-8">
        {!q ? (
          <EmptyState title="Search for a movie or cinema">
            Type a name in the search box above.
          </EmptyState>
        ) : query.isPending ? (
          <div aria-label="Searching">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : count === 0 ? (
          <EmptyState title={`Nothing matches “${q}”`}>
            Check the spelling, or try a shorter search.
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-12">
            {query.data.events.length > 0 && (
              <section aria-labelledby="search-movies">
                <h2
                  id="search-movies"
                  className="mb-6 flex items-baseline gap-3 border-b border-line pb-4 font-display text-3xl font-light"
                >
                  Movies
                  <span aria-hidden="true" className="font-sans text-sm font-normal text-ink-muted">
                    {query.data.events.length}
                  </span>
                </h2>
                <ul className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
                  {query.data.events.map((event) => (
                    <li key={event.id}>
                      <PosterCard event={event} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {query.data.venues.length > 0 && (
              <section aria-labelledby="search-cinemas">
                <h2
                  id="search-cinemas"
                  className="mb-6 flex items-baseline gap-3 border-b border-line pb-4 font-display text-3xl font-light"
                >
                  Cinemas
                  <span aria-hidden="true" className="font-sans text-sm font-normal text-ink-muted">
                    {query.data.venues.length}
                  </span>
                </h2>
                <ul className="flex flex-col gap-3">
                  {query.data.venues.map((venue) => (
                    <li key={venue.id}>
                      <TheatreCard venue={venue} headingLevel={3} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
