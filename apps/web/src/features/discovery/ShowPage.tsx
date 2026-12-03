import { useQuery } from '@tanstack/react-query';
import { formatMoney } from '@theatre-buddy/contracts';
import { useParams } from 'react-router';
import { catalogKeys, fetchShow } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { NotFoundPage } from '../../app/NotFoundPage';
import { InlineAlert } from '../../design-system/InlineAlert';
import { Skeleton } from '../../design-system/Skeleton';
import { QueryError } from '../../design-system/States';
import { ShowSeatSelection } from '../seat-map/ShowSeatSelection';
import { ShowTitleBar } from '../seat-map/ShowTitleBar';

/**
 * The seat layout page (docs/13 §3.5): a light title bar with the film, cinema, date and the
 * day's other show times, then the stage with the seat map, the 3D view and the pay bar.
 * Shows without a seat layout list their prices instead.
 */
export function ShowPage() {
  const { showId = '' } = useParams();
  const show = useQuery({
    queryKey: catalogKeys.show(showId),
    queryFn: ({ signal }) => fetchShow(showId, { signal }),
  });

  if (show.isError && show.error instanceof ApiError && show.error.status === 404)
    return <NotFoundPage />;

  if (show.isPending || show.isError) {
    return (
      <section className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">
        {show.isPending ? (
          <div aria-label="Loading show" className="space-y-3">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <QueryError error={show.error} onRetry={() => void show.refetch()} />
        )}
      </section>
    );
  }

  const data = show.data;
  return (
    <section className="flex w-full flex-col">
      <title>{`${data.event.title} at ${data.venue.name} – Theatre Buddy`}</title>
      <ShowTitleBar show={data} />
      <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
        {data.salesOpen && data.layoutId ? (
          <ShowSeatSelection key={data.id} show={{ ...data, layoutId: data.layoutId }} />
        ) : (
          <div className="max-w-3xl">
            <h2 className="font-display text-2xl">Ticket prices</h2>
            <ul className="mt-4 rounded-lg border border-line bg-paper px-5">
              {data.prices.map((price) => (
                <li
                  key={price.id}
                  className="flex items-center justify-between border-b border-line py-3 last:border-b-0"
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
                  data.salesOpen
                    ? "Seat selection isn't available for this show yet"
                    : 'Tickets are not on sale for this show'
                }
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
