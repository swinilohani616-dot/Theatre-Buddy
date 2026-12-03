import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { catalogKeys, fetchEvents } from '../../api/catalog';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { PosterCard } from '../discovery/components';
import { useCity } from '../discovery/useCity';
import { AuditoriumIllustration } from './AuditoriumIllustration';

function NowShowing() {
  const { city, isLoading: cityLoading } = useCity();
  const filters = { cityId: city?.id };
  const query = useQuery({
    queryKey: catalogKeys.events(filters),
    queryFn: ({ signal }) => fetchEvents(filters, { signal }),
    enabled: !cityLoading,
  });

  return (
    <section aria-labelledby="now-showing" className="mx-auto w-full max-w-7xl px-6 pb-16">
      <div className="mb-6 flex items-baseline justify-between gap-4">
        <h2 id="now-showing" className="font-display text-3xl font-bold">
          Now showing{city ? ` in ${city.name}` : ''}
        </h2>
        <Link to="/movies" className="text-sm text-aisle underline">
          All movies and dates
        </Link>
      </div>
      {query.isPending ? (
        <div
          aria-label="Loading movies"
          className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6"
        >
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-[2/3] w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState title="No movies are on sale here yet">
          Pick another city from the header.
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6">
          {query.data.items.slice(0, 6).map((event) => (
            <li key={event.id}>
              <PosterCard event={event} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function HomePage() {
  return (
    <>
      <section className="mx-auto flex w-full max-w-5xl flex-col items-center px-6 pt-10 pb-16 text-center">
        <title>Theatre Buddy – Find your seat. Feel your view. Enjoy the show.</title>
        <AuditoriumIllustration className="w-full max-w-3xl" />
        <h1 className="mt-6 max-w-3xl font-display text-4xl font-extrabold tracking-[0.01em] text-balance sm:text-5xl">
          See the screen from your seat before you book.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-pretty text-projector-muted">
          Theatre Buddy shows you the view from any seat in 3D, finds seats together for your whole
          group, and holds them while you pay.
        </p>
        <p className="mt-6 max-w-md text-sm text-projector-muted">
          Browse movies, theatres and show times now. Seat selection and booking arrive in the next
          releases.
        </p>
      </section>
      <NowShowing />
    </>
  );
}
