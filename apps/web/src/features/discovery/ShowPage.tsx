import { useQuery } from '@tanstack/react-query';
import { formatMoney } from '@theatre-buddy/contracts';
import { Link, useParams } from 'react-router';
import { catalogKeys, fetchShow } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { NotFoundPage } from '../../app/NotFoundPage';
import { InlineAlert } from '../../design-system/InlineAlert';
import { Skeleton } from '../../design-system/Skeleton';
import { QueryError } from '../../design-system/States';
import { formatDateTime, formatDuration } from '../../lib/format';
import { ShowSeatSelection } from '../seat-map/ShowSeatSelection';

/**
 * Show summary, the interactive seat map and "Reserve seats" (Phase 6). Payment arrives in
 * Phase 7; until then the reserved state says so plainly instead of offering a pay button.
 */
export function ShowPage() {
  const { showId = '' } = useParams();
  const show = useQuery({
    queryKey: catalogKeys.show(showId),
    queryFn: ({ signal }) => fetchShow(showId, { signal }),
  });

  if (show.isError && show.error instanceof ApiError && show.error.status === 404)
    return <NotFoundPage />;

  return (
    <section className="mx-auto w-full max-w-7xl px-6 py-10">
      {show.isPending ? (
        <div aria-label="Loading show" className="space-y-3">
          <Skeleton className="h-12 w-2/3" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : show.isError ? (
        <QueryError error={show.error} onRetry={() => void show.refetch()} />
      ) : (
        <>
          <title>{`${show.data.event.title} at ${show.data.venue.name} – Theatre Buddy`}</title>
          <p className="text-sm text-projector-muted">
            <Link to={`/movies/${show.data.event.slug}`} className="underline">
              {show.data.event.title}
            </Link>
          </p>
          <h1 className="mt-1 font-display text-4xl font-extrabold">
            {formatDateTime(show.data.startsAt, show.data.venue.timezone)}
          </h1>
          <p className="mt-3 text-lg">
            <Link to={`/theatres/${show.data.venue.slug}`} className="hover:text-aisle">
              {show.data.venue.name}
            </Link>
            , {show.data.hall.name}
          </p>
          <p className="mt-1 text-projector-muted">
            {show.data.format}, {formatDuration(show.data.event.durationMinutes)},{' '}
            {show.data.event.language}
          </p>

          {show.data.salesOpen && show.data.layoutId ? (
            <div className="mt-10">
              <h2 className="mb-4 font-display text-2xl font-bold">Choose your seats</h2>
              <ShowSeatSelection show={{ ...show.data, layoutId: show.data.layoutId }} />
            </div>
          ) : (
            <div className="max-w-3xl">
              <h2 className="mt-10 font-display text-2xl font-bold">Ticket prices</h2>
              <ul className="mt-4 rounded-lg bg-house-900 px-5">
                {show.data.prices.map((price) => (
                  <li
                    key={price.id}
                    className="flex items-center justify-between border-b border-house-800 py-3 last:border-b-0"
                  >
                    <span className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="size-3 rounded-sm"
                        style={{ backgroundColor: price.colorHex }}
                      />
                      {price.name}
                    </span>
                    <span className="tabular">{formatMoney(price.price)}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-8">
                <InlineAlert
                  title={
                    show.data.salesOpen
                      ? "Seat selection isn't available for this show yet"
                      : 'Tickets are not on sale for this show'
                  }
                />
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
