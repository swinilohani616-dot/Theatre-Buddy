import { useQuery } from '@tanstack/react-query';
import { formatMoney, type BookingDetail } from '@theatre-buddy/contracts';
import { Link, useParams } from 'react-router';
import { bookingKeys, fetchBooking, fetchTickets } from '../../api/bookings';
import { ApiError } from '../../api/client';
import { ButtonLink } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { Skeleton } from '../../design-system/Skeleton';
import { EmptyState, QueryError } from '../../design-system/States';
import { formatDateTime } from '../../lib/format';
import {
  BookingStatusChip,
  CheckoutFrame,
  DeadlineCountdown,
  PageSkeleton,
  PriceBreakdown,
} from '../checkout/components';
import { STATUS_EXPLANATION } from '../checkout/messages';
import { CancelBooking } from './CancelBooking';
import { TicketCard } from './TicketCard';

function Tickets({ booking }: { booking: BookingDetail }) {
  const { bookingId } = booking;
  const tickets = useQuery({
    queryKey: bookingKeys.tickets(bookingId),
    queryFn: ({ signal }) => fetchTickets(bookingId, { signal }),
  });
  if (tickets.isPending) {
    return (
      <div aria-label="Loading your tickets" className="flex flex-col gap-4">
        <Skeleton className="h-56" />
        <Skeleton className="h-56" />
      </div>
    );
  }
  if (tickets.isError) {
    return <QueryError error={tickets.error} onRetry={() => void tickets.refetch()} />;
  }
  if (tickets.data.tickets.length === 0) {
    return (
      <EmptyState title="Your tickets are being issued">
        They will appear here in a moment, and we'll email them to you.
      </EmptyState>
    );
  }
  return (
    <ul aria-label="Tickets" className="flex flex-col gap-4">
      {tickets.data.tickets.map((ticket) => (
        <TicketCard key={ticket.ticketId} ticket={ticket} booking={booking} />
      ))}
    </ul>
  );
}

function StatusSection({ booking }: { booking: BookingDetail }) {
  if (booking.status === 'CONFIRMED') {
    return (
      <>
        <InlineAlert tone="success" title="You're booked!">
          Show these QR codes at the entrance. They're always here in My bookings.
        </InlineAlert>
        <h2 className="mt-12 font-display text-3xl font-light">Your tickets</h2>
        <div className="mt-4">
          <Tickets booking={booking} />
        </div>
      </>
    );
  }
  if (booking.status === 'PENDING_PAYMENT') {
    return (
      <InlineAlert
        title="This booking is waiting for payment"
        action={
          <ButtonLink to={`/bookings/${booking.bookingId}/pay`}>Continue to payment</ButtonLink>
        }
      >
        {booking.paymentDeadline ? (
          <DeadlineCountdown deadline={booking.paymentDeadline} suffix="left to pay." />
        ) : (
          'Complete the payment to get your tickets.'
        )}
      </InlineAlert>
    );
  }
  return (
    <InlineAlert title={STATUS_EXPLANATION[booking.status] ?? 'This booking is not active.'} />
  );
}

/** A booking: the confirmation page with ticket QR codes, and the booking's later states. */
export function BookingPage() {
  const { bookingId = '' } = useParams();
  const booking = useQuery({
    queryKey: bookingKeys.detail(bookingId),
    queryFn: ({ signal }) => fetchBooking(bookingId, { signal }),
  });

  if (booking.isPending) {
    return (
      <CheckoutFrame title="Your booking">
        <PageSkeleton label="Loading your booking" />
      </CheckoutFrame>
    );
  }
  if (booking.isError) {
    return (
      <CheckoutFrame title="Your booking">
        {booking.error instanceof ApiError && booking.error.status === 404 ? (
          <EmptyState title="We couldn't find this booking">
            <Link to="/bookings" className="underline">
              See your bookings
            </Link>
          </EmptyState>
        ) : (
          <QueryError error={booking.error} onRetry={() => void booking.refetch()} />
        )}
      </CheckoutFrame>
    );
  }

  const detail = booking.data;
  return (
    <CheckoutFrame title={`Booking ${detail.bookingRef}`}>
      <Link to="/bookings" className="text-sm text-ink-muted underline">
        My bookings
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-5xl font-light tracking-[-0.015em]">
          {detail.show.eventTitle}
        </h1>
        <BookingStatusChip status={detail.status} />
      </div>
      <p className="mt-2 font-mono">{formatDateTime(detail.show.startsAt, detail.show.timezone)}</p>
      <p className="text-ink-muted">
        {detail.show.venueName}, {detail.show.hallName}
      </p>
      <p className="mt-1 text-sm text-ink-muted">
        Booking reference{' '}
        <span className="font-mono font-semibold text-ink">{detail.bookingRef}</span>
      </p>

      <div className="mt-6" aria-live="polite">
        <StatusSection booking={detail} />
      </div>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <div className="rounded-lg bg-paper border border-line p-5">
          <h2 className="font-display text-2xl font-light">Seats</h2>
          <ul className="mt-3 flex flex-col gap-1">
            {detail.seats.map((seat) => (
              <li key={seat.label} className="flex justify-between gap-4 text-sm">
                <span>
                  <span className="font-mono font-semibold">{seat.label}</span>{' '}
                  <span className="text-ink-muted">{seat.category}</span>
                </span>
                <span className="tabular">{formatMoney(seat.price)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg bg-paper border border-line p-5">
          <PriceBreakdown price={detail} couponCode={detail.coupon?.code ?? null} />
        </div>
      </div>

      <div className="mt-8">
        <CancelBooking booking={detail} />
      </div>
    </CheckoutFrame>
  );
}
