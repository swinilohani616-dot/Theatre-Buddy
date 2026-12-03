import { useInfiniteQuery } from '@tanstack/react-query';
import { formatMoney, type BookingListItem } from '@theatre-buddy/contracts';
import { Link } from 'react-router';
import { bookingKeys, fetchMyBookings } from '../../api/bookings';
import { Button, ButtonLink } from '../../design-system/Button';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { formatDateTime } from '../../lib/format';
import { BookingStatusChip } from '../checkout/components';

export const MY_BOOKINGS_PAGE_SIZE = 10;

/** Where a booking card leads: unpaid bookings go straight to the payment step. */
export const bookingHref = (item: Pick<BookingListItem, 'bookingId' | 'status'>) =>
  item.status === 'PENDING_PAYMENT'
    ? `/bookings/${item.bookingId}/pay`
    : `/bookings/${item.bookingId}`;

function BookingCard({ item }: { item: BookingListItem }) {
  return (
    <li>
      <Link
        to={bookingHref(item)}
        className="flex flex-col gap-1 rounded-lg bg-house-900 p-4 hover:bg-house-800"
      >
        <span className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-display text-xl font-bold">{item.show.eventTitle}</span>
          <BookingStatusChip status={item.status} />
        </span>
        <span>{formatDateTime(item.show.startsAt, item.show.timezone)}</span>
        <span className="text-sm text-projector-muted">
          {item.show.venueName}, {item.show.hallName} · Seats {item.seatLabels.join(', ')}
        </span>
        <span className="flex justify-between gap-3 text-sm text-projector-muted">
          <span>Ref {item.bookingRef}</span>
          <span className="tabular text-projector">{formatMoney(item.total)}</span>
        </span>
        {item.status === 'PENDING_PAYMENT' && (
          <span className="text-sm font-semibold text-aisle">Continue to payment →</span>
        )}
      </Link>
    </li>
  );
}

/** Booking history ("My bookings"), newest first, with cursor pagination. */
export function MyBookingsPage() {
  const bookings = useInfiniteQuery({
    queryKey: bookingKeys.mine,
    queryFn: ({ pageParam, signal }) =>
      fetchMyBookings(pageParam, { signal, limit: MY_BOOKINGS_PAGE_SIZE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = bookings.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section className="mx-auto w-full max-w-3xl px-6 py-10">
      <title>My bookings – Theatre Buddy</title>
      <h1 className="font-display text-3xl font-bold">My bookings</h1>
      <div className="mt-6">
        {bookings.isPending ? (
          <div aria-label="Loading your bookings" className="flex flex-col gap-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : bookings.isError && items.length === 0 ? (
          <QueryError error={bookings.error} onRetry={() => void bookings.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="No bookings yet">
            <p>Pick a movie and your seats; your tickets will appear here.</p>
            <ButtonLink to="/movies" className="mt-4">
              Browse movies
            </ButtonLink>
          </EmptyState>
        ) : (
          <>
            <ul aria-label="Your bookings" className="flex flex-col gap-3">
              {items.map((item) => (
                <BookingCard key={item.bookingId} item={item} />
              ))}
            </ul>
            {bookings.isFetchNextPageError && (
              <p role="alert" className="mt-3 text-sm text-danger">
                More bookings couldn't be loaded. Try again.
              </p>
            )}
            {bookings.hasNextPage && (
              <Button
                variant="secondary"
                className="mt-4"
                onClick={() => void bookings.fetchNextPage()}
                disabled={bookings.isFetchingNextPage}
              >
                {bookings.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
