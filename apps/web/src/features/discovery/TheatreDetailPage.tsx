import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { catalogKeys, fetchVenue, fetchVenueShows } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { NotFoundPage } from '../../app/NotFoundPage';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { relativeDayLabel } from '../../lib/format';
import { AmenityList, DateStrip, ShowtimeList } from './components';
import { useDateParam } from './useDateParam';

export function TheatreDetailPage() {
  const { slug = '' } = useParams();
  const venue = useQuery({
    queryKey: catalogKeys.venue(slug),
    queryFn: ({ signal }) => fetchVenue(slug, { signal }),
  });
  // Dates follow the theatre's own time zone once it has loaded.
  const timeZone = venue.data?.timezone ?? 'UTC';
  const { date, dates, setDate } = useDateParam(timeZone);
  const shows = useQuery({
    queryKey: catalogKeys.venueShows(slug, date),
    queryFn: ({ signal }) => fetchVenueShows(slug, date, { signal }),
    enabled: venue.isSuccess,
  });

  if (venue.isError && venue.error instanceof ApiError && venue.error.status === 404)
    return <NotFoundPage />;

  return (
    <section className="mx-auto w-full max-w-5xl px-6 py-10">
      {venue.isPending ? (
        <div aria-label="Loading theatre" className="space-y-3">
          <Skeleton className="h-12 w-1/2" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : venue.isError ? (
        <QueryError error={venue.error} onRetry={() => void venue.refetch()} />
      ) : (
        <>
          <title>{`${venue.data.name} – Theatre Buddy`}</title>
          <h1 className="font-display text-4xl font-extrabold sm:text-5xl">{venue.data.name}</h1>
          <p className="mt-2 text-projector-muted">
            {[
              venue.data.address.line1,
              venue.data.address.line2,
              venue.data.city.name,
              venue.data.address.postalCode,
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
          {venue.data.description && (
            <p className="mt-4 max-w-2xl text-pretty">{venue.data.description}</p>
          )}
          <div className="mt-4">
            <AmenityList amenities={venue.data.amenities} />
          </div>
          <p className="mt-4 text-sm text-projector-muted">
            Screens: {venue.data.halls.map((h) => `${h.name} (${h.formats.join(', ')})`).join('; ')}
          </p>

          <h2 className="mt-12 font-display text-2xl font-bold">Show times</h2>
          <div className="mt-4">
            <DateStrip dates={dates} selected={date} timeZone={timeZone} onSelect={setDate} />
          </div>
          <div className="mt-6">
            {shows.isPending ? (
              <Skeleton className="h-28 w-full" />
            ) : shows.isError ? (
              <QueryError error={shows.error} onRetry={() => void shows.refetch()} />
            ) : shows.data.events.length === 0 ? (
              <EmptyState title={`No shows ${relativeDayLabel(date, timeZone).toLowerCase()}`}>
                Try another date.
              </EmptyState>
            ) : (
              <ul className="flex flex-col gap-4">
                {shows.data.events.map(({ event, shows: list }) => (
                  <li key={event.id} className="flex gap-4 rounded-lg bg-house-900 p-5">
                    {event.posterUrl && (
                      <img
                        src={event.posterUrl}
                        alt=""
                        width={64}
                        height={96}
                        className="h-24 w-16 shrink-0 rounded-sm"
                      />
                    )}
                    <div className="flex flex-col gap-3">
                      <h3 className="font-semibold">
                        <Link to={`/movies/${event.slug}`} className="hover:text-aisle">
                          {event.title}
                        </Link>
                      </h3>
                      <ShowtimeList shows={list} timeZone={timeZone} />
                    </div>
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
