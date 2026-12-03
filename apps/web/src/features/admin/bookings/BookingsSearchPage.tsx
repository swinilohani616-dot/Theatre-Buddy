import { useInfiniteQuery } from '@tanstack/react-query';
import { formatMoney, type AdminBookingListItem } from '@theatre-buddy/contracts';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '../../../design-system/Button';
import { Skeleton } from '../../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../../design-system/States';
import { formatDateTime } from '../../../lib/format';
import { BookingStatusChip } from '../../checkout/components';
import { PageHeader } from '../shows/ui/PageHeader';
import { useOperationsOptions } from '../shows/useOptions';
import { adminBookingKeys, searchBookings } from './api';
import { BookingSearchForm } from './BookingSearchForm';
import { searchFromParams, searchToParams, toBookingsQuery } from './search';

/** /admin/bookings: search bookings of the theatres the operator may see. */
export function BookingsSearchPage() {
  const [params, setParams] = useSearchParams();
  const search = useMemo(() => searchFromParams(params), [params]);
  const validated = toBookingsQuery(search);
  const query = validated.ok ? validated.query : {};
  const options = useOperationsOptions();
  const bookings = useInfiniteQuery({
    queryKey: adminBookingKeys.search(query),
    queryFn: ({ pageParam, signal }) =>
      searchBookings({ ...query, ...(pageParam && { cursor: pageParam }) }, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = bookings.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section className="flex flex-col gap-6">
      <PageHeader title="Bookings" />
      <BookingSearchForm
        key={params.toString()}
        initial={search}
        venues={options.data?.venues ?? []}
        onSearch={(next) => setParams(searchToParams(next))}
      />
      {bookings.isError ? (
        <QueryError error={bookings.error} onRetry={() => void bookings.refetch()} />
      ) : bookings.isPending ? (
        <div aria-label="Loading bookings">
          <Skeleton className="h-48 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="No bookings match">Try another reference, email or date.</EmptyState>
      ) : (
        <>
          <ul aria-label="Bookings" className="flex flex-col gap-2">
            {items.map((item) => (
              <BookingRow key={item.id} item={item} />
            ))}
          </ul>
          {bookings.hasNextPage && (
            <Button
              variant="secondary"
              className="self-center"
              disabled={bookings.isFetchingNextPage}
              onClick={() => void bookings.fetchNextPage()}
            >
              {bookings.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

function BookingRow({ item }: { item: AdminBookingListItem }) {
  return (
    <li>
      <Link
        to={`/admin/bookings/${item.id}`}
        className="grid gap-1 rounded-lg bg-house-900 p-4 hover:bg-house-800 sm:grid-cols-[8rem_minmax(0,1fr)_auto]"
      >
        <span className="font-mono font-semibold">{item.bookingRef}</span>
        <span className="flex flex-col">
          <span>
            {item.show.eventTitle} · {formatDateTime(item.show.startsAt, item.show.timezone)}
          </span>
          <span className="text-sm text-projector-muted">
            {item.show.venueName}, {item.show.hallName} · Seats {item.seatLabels.join(', ')}
          </span>
          <span className="text-sm text-projector-muted">
            {item.customerName} ({item.customerEmail})
          </span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <BookingStatusChip status={item.status} />
          <span className="tabular">{formatMoney(item.total)}</span>
        </span>
      </Link>
    </li>
  );
}
