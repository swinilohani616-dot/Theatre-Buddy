import { useQuery } from '@tanstack/react-query';
import type { AdminBookingDetail } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { Skeleton } from '../../../../design-system/Skeleton';
import { QueryError } from '../../../../design-system/States';
import { formatDateTime } from '../../../../lib/format';
import { BookingStatusChip } from '../../../checkout/components';
import { PageHeader } from '../../shows/ui/PageHeader';
import { adminBookingKeys, fetchAdminBooking } from '../api';
import { Payments, SeatsAndAmounts, Tickets, Timeline } from './BookingSections';
import { RefundDialog } from './RefundDialog';
import { useRefund } from './useRefund';

const back = { to: '/admin/bookings', label: 'Bookings' };

/** /admin/bookings/:bookingId: everything about one booking, and refunding it. */
export function BookingDetailPage() {
  const { bookingId = '' } = useParams();
  const booking = useQuery({
    queryKey: adminBookingKeys.detail(bookingId),
    queryFn: ({ signal }) => fetchAdminBooking(bookingId, { signal }),
  });
  if (booking.isError) {
    return (
      <section className="flex flex-col gap-6">
        <PageHeader title="Booking" back={back} />
        <QueryError error={booking.error} onRetry={() => void booking.refetch()} />
      </section>
    );
  }
  if (!booking.data) {
    return (
      <section aria-label="Loading the booking" className="flex flex-col gap-4">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </section>
    );
  }
  return <BookingDetail booking={booking.data} />;
}

function BookingDetail({ booking }: { booking: AdminBookingDetail }) {
  const tz = booking.show.timezone;
  const refund = useRefund(booking.id);
  const [refunding, setRefunding] = useState(false);
  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title={`Booking ${booking.bookingRef}`}
        back={back}
        actions={
          booking.refundable.allowed && (
            <Button onClick={() => setRefunding(true)}>Refund booking</Button>
          )
        }
      >
        <p className="flex flex-wrap items-center gap-3 text-projector-muted">
          <BookingStatusChip status={booking.status} />
          <span>
            {booking.customer.fullName} ({booking.customer.email})
          </span>
          {booking.contactEmail !== booking.customer.email && (
            <span>Contact: {booking.contactEmail}</span>
          )}
        </p>
      </PageHeader>

      {refund.data && (
        <InlineAlert tone="success" title="Refund started">
          The booking is {refund.data.status.replaceAll('_', ' ').toLowerCase()}.
        </InlineAlert>
      )}
      {!booking.refundable.allowed && booking.refundable.reason && (
        <p className="text-sm text-projector-muted">
          No refund possible: {booking.refundable.reason}
        </p>
      )}

      <section className="rounded-lg bg-house-900 p-5">
        <h2 className="sr-only">Show</h2>
        <p className="font-display text-xl font-bold">{booking.show.eventTitle}</p>
        <p>{formatDateTime(booking.show.startsAt, tz)}</p>
        <p className="text-sm text-projector-muted">
          {booking.show.venueName}, {booking.show.hallName} ·{' '}
          <Link to={`/admin/shows/${booking.show.id}`} className="text-signal-text hover:underline">
            Show details
          </Link>{' '}
          ·{' '}
          <Link
            to={`/admin/shows/${booking.show.id}/seats`}
            className="text-signal-text hover:underline"
          >
            Seat monitor
          </Link>
        </p>
        <p className="mt-2 text-xs text-projector-muted">
          Booked {formatDateTime(booking.createdAt, tz)}
          {booking.confirmedAt && `, confirmed ${formatDateTime(booking.confirmedAt, tz)}`}
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <SeatsAndAmounts booking={booking} />
        <Payments booking={booking} tz={tz} />
        <Tickets booking={booking} tz={tz} />
        <Timeline booking={booking} tz={tz} />
      </div>

      {refunding && (
        <RefundDialog
          bookingRef={booking.bookingRef}
          total={booking.total}
          pending={refund.isPending}
          error={refund.error}
          onClose={() => {
            refund.resetAttempt();
            setRefunding(false);
          }}
          onConfirm={(reason) => refund.mutate(reason, { onSuccess: () => setRefunding(false) })}
        />
      )}
    </section>
  );
}
