import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { catalogKeys, fetchEvent, fetchEventShows } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { NotFoundPage } from '../../app/NotFoundPage';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { formatDuration, relativeDayLabel } from '../../lib/format';
import { DateStrip, ShowtimeList } from './components';
import { useCity } from './useCity';
import { useDateParam } from './useDateParam';

export function MovieDetailPage() {
  const { slug = '' } = useParams();
  const { city, timeZone, isLoading: cityLoading } = useCity();
  const { date, dates, setDate } = useDateParam(timeZone);

  const event = useQuery({
    queryKey: catalogKeys.event(slug),
    queryFn: ({ signal }) => fetchEvent(slug, { signal }),
  });
  const shows = useQuery({
    queryKey: catalogKeys.eventShows(slug, date, city?.id),
    queryFn: ({ signal }) => fetchEventShows(slug, date, city?.id, { signal }),
    enabled: event.isSuccess && !cityLoading,
  });

  if (event.isError && event.error instanceof ApiError && event.error.status === 404)
    return <NotFoundPage />;

  return (
    <section className="mx-auto w-full max-w-7xl px-6 py-10">
      {event.isPending ? (
        <div aria-label="Loading movie" className="flex gap-8">
          <Skeleton className="aspect-[2/3] w-48" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        </div>
      ) : event.isError ? (
        <QueryError error={event.error} onRetry={() => void event.refetch()} />
      ) : (
        <>
          <title>{`${event.data.title} – Theatre Buddy`}</title>
          <div className="flex flex-col gap-8 sm:flex-row">
            {event.data.posterUrl && (
              <img
                src={event.data.posterUrl}
                alt=""
                width={400}
                height={600}
                className="aspect-[2/3] w-40 shrink-0 rounded-md sm:w-56"
              />
            )}
            <div className="max-w-2xl">
              <h1 className="font-display text-4xl font-extrabold sm:text-5xl">
                {event.data.title}
              </h1>
              <p className="mt-3 text-projector-muted">
                {[
                  event.data.certification,
                  event.data.language,
                  formatDuration(event.data.durationMinutes),
                  event.data.genres.join(', '),
                ]
                  .filter(Boolean)
                  .join(', ')}
              </p>
              <p className="mt-5 text-lg text-pretty">{event.data.synopsis}</p>
              {event.data.formats.length > 0 && (
                <p className="mt-4 text-sm text-projector-muted">
                  Showing in {event.data.formats.join(', ')}
                </p>
              )}
            </div>
          </div>

          <h2 className="mt-12 font-display text-2xl font-bold">
            Show times{city ? ` in ${city.name}` : ''}
          </h2>
          <div className="mt-4">
            <DateStrip dates={dates} selected={date} timeZone={timeZone} onSelect={setDate} />
          </div>
          <div className="mt-6">
            {shows.isPending ? (
              <Skeleton className="h-28 w-full" />
            ) : shows.isError ? (
              <QueryError error={shows.error} onRetry={() => void shows.refetch()} />
            ) : shows.data.venues.length === 0 ? (
              <EmptyState title={`No shows ${relativeDayLabel(date, timeZone).toLowerCase()}`}>
                Try another date.
              </EmptyState>
            ) : (
              <ul className="flex flex-col gap-4">
                {shows.data.venues.map(({ venue, shows: list }) => (
                  <li key={venue.id} className="rounded-lg bg-house-900 p-5">
                    <h3 className="mb-3 font-semibold">
                      <Link to={`/theatres/${venue.slug}`} className="hover:text-aisle">
                        {venue.name}
                      </Link>
                    </h3>
                    <ShowtimeList shows={list} timeZone={venue.timezone} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
