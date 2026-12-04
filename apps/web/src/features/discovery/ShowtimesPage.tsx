import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { catalogKeys, fetchEvent, fetchEventShows } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { NotFoundPage } from '../../app/NotFoundPage';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { relativeDayLabel } from '../../lib/format';
import { AmenityList, Certificate, PAGE } from './components';
import { DateStrip } from './DateStrip';
import { FilterBar, filterGroup } from './FilterBar';
import { AvailabilityLegend, ShowtimeChips } from './ShowtimeChip';
import {
  dayPhrase,
  filterShows,
  hasFilters,
  NO_FILTERS,
  PRICE_BANDS,
  readShowFilters,
  TIME_OF_DAY_LABELS,
  TIMES_OF_DAY,
  toggle,
  writeShowFilters,
  type ShowFilters,
} from './showtimes';
import { useCity } from './useCity';
import { useDateParam } from './useDateParam';

/**
 * A film's show times (`/movies/:slug/shows?date=…&format=…`): title bar, date strip,
 * filters (format, price, time of day), then one row per cinema with its time chips.
 */
export function ShowtimesPage() {
  const { slug = '' } = useParams();
  const { city, timeZone, isLoading: cityLoading } = useCity();
  const { date, dates, setDate } = useDateParam(timeZone);
  const [params, setParams] = useSearchParams();
  const filters = readShowFilters(params);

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

  const setFilters = (next: ShowFilters) =>
    setParams((current) => writeShowFilters(current, next), { replace: true });

  const now = new Date();
  const venues = (shows.data?.venues ?? [])
    .map((entry) => ({
      ...entry,
      shows: filterShows(entry.shows, filters, entry.venue.timezone),
    }))
    .filter((entry) => entry.shows.length > 0);
  const day = relativeDayLabel(date, timeZone);

  return (
    <>
      <div className="grain border-b border-line">
        <div className={`${PAGE} py-10 sm:py-14`}>
          {event.isPending ? (
            <Skeleton className="h-10 w-1/2" />
          ) : event.isError ? (
            <QueryError error={event.error} onRetry={() => void event.refetch()} />
          ) : (
            <>
              <title>{`${event.data.title}: show times – Theatre Buddy`}</title>
              <p className="text-sm">
                <Link
                  to={`/movies/${event.data.slug}`}
                  className="text-ink-muted underline underline-offset-4 hover:text-ink"
                >
                  About the movie
                </Link>
              </p>
              <h1 className="mt-1 font-display text-4xl font-light tracking-[-0.015em] sm:text-5xl">
                {event.data.title}
                <span className="font-sans text-lg font-normal text-ink-muted">
                  {' '}
                  – {event.data.language}
                </span>
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                {event.data.certification && <Certificate value={event.data.certification} />}
                {event.data.genres.map((genre) => (
                  <span key={genre} className="rounded-sm border border-line px-2 py-0.5">
                    {genre}
                  </span>
                ))}
              </p>
            </>
          )}
        </div>
      </div>

      <div className={`${PAGE} py-6`}>
        <DateStrip dates={dates} selected={date} timeZone={timeZone} onSelect={setDate} />

        <section aria-labelledby="show-filters" className="mt-5 border-y border-line py-4">
          <h2 id="show-filters" className="sr-only">
            Filters
          </h2>
          <FilterBar
            onClear={() => setFilters(NO_FILTERS)}
            groups={[
              filterGroup({
                id: 'format',
                label: 'Format',
                // The film's formats, plus any chosen one (so it can be switched off).
                options: [...new Set([...(event.data?.formats ?? []), ...filters.formats])].map(
                  (value) => ({ value, label: value }),
                ),
                selected: filters.formats,
                onToggle: (value) =>
                  setFilters({ ...filters, formats: toggle(filters.formats, value) }),
              }),
              filterGroup({
                id: 'price',
                label: 'Price',
                options: PRICE_BANDS.map((band) => ({ value: band.id, label: band.label })),
                selected: filters.prices,
                onToggle: (value) =>
                  setFilters({ ...filters, prices: toggle(filters.prices, value) }),
              }),
              filterGroup({
                id: 'time',
                label: 'Show time',
                options: TIMES_OF_DAY.map((value) => ({
                  value,
                  label: TIME_OF_DAY_LABELS[value].label,
                  hint: TIME_OF_DAY_LABELS[value].range,
                })),
                selected: filters.times,
                onToggle: (value) =>
                  setFilters({ ...filters, times: toggle(filters.times, value) }),
              }),
            ]}
          />
        </section>

        <section aria-labelledby="cinemas-heading" className="mt-6">
          <h2 id="cinemas-heading" className="sr-only">
            Cinemas{city ? ` in ${city.name}` : ''}
          </h2>
          {event.isPending || shows.isPending ? (
            <div aria-label="Loading show times" className="space-y-3">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : shows.isError ? (
            <QueryError error={shows.error} onRetry={() => void shows.refetch()} />
          ) : shows.data.venues.length === 0 ? (
            <EmptyState title={`No shows ${dayPhrase(day)}`}>Try another date.</EmptyState>
          ) : venues.length === 0 && hasFilters(filters) ? (
            <EmptyState title="No shows match these filters">
              Remove a filter, or try another date.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-paper">
              {venues.map(({ venue, shows: list }) => (
                <li
                  key={venue.id}
                  className="grid gap-4 p-5 md:grid-cols-[minmax(0,18rem)_1fr] md:gap-8"
                >
                  <div className="min-w-0">
                    <h3 className="font-semibold leading-snug">
                      <Link
                        to={`/theatres/${venue.slug}`}
                        className="hover:underline hover:underline-offset-4"
                      >
                        {venue.name}
                      </Link>
                    </h3>
                    <p className="mt-1 truncate text-sm text-ink-muted" title={venue.address.line1}>
                      {venue.address.line1}
                    </p>
                    <div className="mt-2">
                      <AmenityList amenities={venue.amenities} />
                    </div>
                  </div>
                  <ShowtimeChips shows={list} timeZone={venue.timezone} now={now} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="mt-6">
          <AvailabilityLegend />
        </div>
      </div>
    </>
  );
}
