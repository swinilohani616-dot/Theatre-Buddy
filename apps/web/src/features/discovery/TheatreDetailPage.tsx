import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { catalogKeys, fetchVenue, fetchVenueShows } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { NotFoundPage } from '../../app/NotFoundPage';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { relativeDayLabel } from '../../lib/format';
import { AmenityList, Certificate, PAGE } from './components';
import { DateStrip } from './DateStrip';
import { AvailabilityLegend, ShowtimeChips } from './ShowtimeChip';
import { dayPhrase } from './showtimes';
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

  const now = new Date();

  return (
    <>
      <div className="grain border-b border-line">
        <div className={`${PAGE} py-6 sm:py-8`}>
          {venue.isPending ? (
            <div aria-label="Loading cinema" className="space-y-3">
              <Skeleton className="h-12 w-1/2" />
              <Skeleton className="h-6 w-2/3" />
            </div>
          ) : venue.isError ? (
            <QueryError error={venue.error} onRetry={() => void venue.refetch()} />
          ) : (
            <>
              <title>{`${venue.data.name} – Theatre Buddy`}</title>
              <h1 className="font-display text-4xl font-light tracking-[-0.015em] sm:text-6xl">
                {venue.data.name}
              </h1>
              <p className="mt-2 text-ink-muted">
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
                <p className="mt-3 max-w-2xl text-pretty">{venue.data.description}</p>
              )}
              <div className="mt-3">
                <AmenityList amenities={venue.data.amenities} />
              </div>
              <p className="mt-3 text-sm text-ink-muted">
                Screens:{' '}
                {venue.data.halls.map((h) => `${h.name} (${h.formats.join(', ')})`).join('; ')}
              </p>
            </>
          )}
        </div>
      </div>

      {venue.isSuccess && (
        <div className={`${PAGE} py-6`}>
          <h2 className="font-display text-3xl font-light">Show times</h2>
          <div className="mt-3 border-b border-line pb-4">
            <DateStrip dates={dates} selected={date} timeZone={timeZone} onSelect={setDate} />
          </div>
          <div className="mt-6">
            {shows.isPending ? (
              <Skeleton className="h-28 w-full" />
            ) : shows.isError ? (
              <QueryError error={shows.error} onRetry={() => void shows.refetch()} />
            ) : shows.data.events.length === 0 ? (
              <EmptyState title={`No shows ${dayPhrase(relativeDayLabel(date, timeZone))}`}>
                Try another date.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
                {shows.data.events.map(({ event, shows: list }) => (
                  <li key={event.id} className="flex gap-4 p-5 sm:gap-6">
                    {event.posterUrl ? (
                      <img
                        src={event.posterUrl}
                        alt=""
                        width={64}
                        height={96}
                        loading="lazy"
                        className="h-24 w-16 shrink-0 rounded-sm border border-line object-cover"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="h-24 w-16 shrink-0 rounded-sm border border-line bg-sunk"
                      />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col gap-3">
                      <div>
                        <h3 className="font-semibold leading-snug">
                          <Link
                            to={`/movies/${event.slug}`}
                            className="hover:underline hover:underline-offset-4"
                          >
                            {event.title}
                          </Link>
                        </h3>
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                          {event.certification && <Certificate value={event.certification} />}
                          <span>{event.language}</span>
                        </p>
                      </div>
                      <ShowtimeChips shows={list} timeZone={timeZone} now={now} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="mt-6">
            <AvailabilityLegend />
          </div>
        </div>
      )}
    </>
  );
}
