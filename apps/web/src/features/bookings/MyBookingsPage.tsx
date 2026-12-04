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
  const when = formatDateTime(item.show.startsAt, item.show.timezone);
  const split = when.lastIndexOf(', ');
  return (
    <li>
      <Link
        to={bookingHref(item)}
        className="flex overflow-hidden rounded-lg border border-line bg-paper transition-colors duration-300 hover:border-gold/60"
      >
        {/* A sliver of the ticket stub: the show's date and time on the stage colour. */}
        <span
          aria-hidden="true"
          className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 bg-stage px-2 py-4 text-center text-bone"
        >
          <span className="font-mono text-xs text-bone-muted">{when.slice(0, split)}</span>
          <span className="font-mono text-base font-semibold">{when.slice(split + 2)}</span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1 p-4">
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-display text-2xl font-light">{item.show.eventTitle}</span>
            <BookingStatusChip status={item.status} />
          </span>
          <span className="font-mono text-sm">{when}</span>
          <span className="text-sm text-ink-muted">
            {item.show.venueName}, {item.show.hallName} · Seats{' '}
            <span className="font-mono">{item.seatLabels.join(', ')}</span>
          </span>
          <span className="flex justify-between gap-3 text-sm text-ink-muted">
            <span>
              Ref <span className="font-mono">{item.bookingRef}</span>
            </span>
            <span className="tabular text-ink">{formatMoney(item.total)}</span>
          </span>
          {item.status === 'PENDING_PAYMENT' && (
            <span className="text-sm font-semibold text-signal-text">Continue to payment →</span>
          )}
        </span>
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
      <h1 className="font-display text-5xl font-light tracking-[-0.015em]">My bookings</h1>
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
