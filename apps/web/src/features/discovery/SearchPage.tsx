import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { catalogKeys, fetchSearch } from '../../api/catalog';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { PosterCard, TheatreCard } from './components';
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

  return (
    <section className="mx-auto w-full max-w-5xl px-6 py-10">
      <title>{q ? `“${q}” – Theatre Buddy` : 'Search – Theatre Buddy'}</title>
      <h1 className="font-display text-4xl font-extrabold">
        {q ? `Results for “${q}”` : 'Search'}
      </h1>
      {city && <p className="mt-2 text-projector-muted">In {city.name}</p>}

      <div className="mt-8">
        {!q ? (
          <EmptyState title="Search for a movie or theatre">
            Type a name in the search box above.
          </EmptyState>
        ) : query.isPending ? (
          <div aria-label="Searching">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : query.data.events.length === 0 && query.data.venues.length === 0 ? (
          <EmptyState title={`Nothing matches “${q}”`}>
            Check the spelling, or try a shorter search.
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-12">
            {query.data.events.length > 0 && (
              <div>
                <h2 className="mb-4 font-display text-2xl font-bold">Movies</h2>
                <ul className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-5">
                  {query.data.events.map((event) => (
                    <li key={event.id}>
                      <PosterCard event={event} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {query.data.venues.length > 0 && (
              <div>
                <h2 className="mb-4 font-display text-2xl font-bold">Theatres</h2>
                <ul className="flex flex-col gap-4">
                  {query.data.venues.map((venue) => (
                    <li key={venue.id}>
                      <TheatreCard venue={venue} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
