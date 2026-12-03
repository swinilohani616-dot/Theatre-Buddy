import { useQuery } from '@tanstack/react-query';
import { catalogKeys, fetchEvents } from '../../api/catalog';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { relativeDayLabel } from '../../lib/format';
import { DateStrip, PosterCard } from './components';
import { useCity } from './useCity';
import { useDateParam } from './useDateParam';

export function MoviesPage() {
  const { city, timeZone, isLoading: cityLoading } = useCity();
  const { date, dates, setDate } = useDateParam(timeZone);
  const filters = { cityId: city?.id, date };
  const query = useQuery({
    queryKey: catalogKeys.events(filters),
    queryFn: ({ signal }) => fetchEvents(filters, { signal }),
    enabled: !cityLoading,
  });

  return (
    <section className="mx-auto w-full max-w-7xl px-6 py-10">
      <title>Movies – Theatre Buddy</title>
      <h1 className="font-display text-4xl font-extrabold">
        Movies{city ? ` in ${city.name}` : ''}
      </h1>
      <div className="mt-6">
        <DateStrip dates={dates} selected={date} timeZone={timeZone} onSelect={setDate} />
      </div>

      <div className="mt-8">
        {query.isPending ? (
          <div
            aria-label="Loading movies"
            className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-5"
          >
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="aspect-[2/3] w-full" />
            ))}
          </div>
        ) : query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : query.data.items.length === 0 ? (
          <EmptyState
            title={`Nothing is showing ${relativeDayLabel(date, timeZone).toLowerCase()}`}
          >
            Try another date{city ? ' or another city' : ''}.
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-5">
            {query.data.items.map((event) => (
              <li key={event.id}>
                <PosterCard event={event} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
