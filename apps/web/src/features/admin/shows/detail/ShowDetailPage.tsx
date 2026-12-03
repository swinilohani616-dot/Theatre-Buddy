import type { AdminShowDetail } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { useParams } from 'react-router';
import { ApiError } from '../../../../api/client';
import { Button, ButtonLink } from '../../../../design-system/Button';
import { InlineAlert } from '../../../../design-system/InlineAlert';
import { Skeleton } from '../../../../design-system/Skeleton';
import { QueryError } from '../../../../design-system/States';
import { formatDateTime } from '../../../../lib/format';
import { canCancel, canCloseSales, canOpenSales } from '../model';
import { PageHeader } from '../ui/PageHeader';
import { ShowStatusBadge } from '../ui/StatusBadge';
import { CancellationProgress } from './CancellationProgress';
import { CancelShowDialog } from './CancelShowDialog';
import { ShowPricesCard } from './ShowPricesCard';
import { useShowDetail } from './useShowDetail';

const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong. Try again.';

/** /admin/shows/:showId: one show, its prices, sales, cancellation and refund progress. */
export function ShowDetailPage() {
  const { showId = '' } = useParams();
  const detail = useShowDetail(showId);
  const { show } = detail;

  if (show.isError) {
    return (
      <section className="flex flex-col gap-6">
        <PageHeader title="Show" back={{ to: '/admin/shows', label: 'Shows' }} />
        <QueryError error={show.error} onRetry={() => void show.refetch()} />
      </section>
    );
  }
  if (!show.data) {
    return (
      <section aria-label="Loading the show" className="flex flex-col gap-4">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-48 w-full" />
      </section>
    );
  }
  return <ShowDetail show={show.data} detail={detail} />;
}

function ShowDetail({
  show,
  detail,
}: {
  show: AdminShowDetail;
  detail: ReturnType<typeof useShowDetail>;
}) {
  const [cancelling, setCancelling] = useState(false);
  const when = formatDateTime(show.startsAt, show.venue.timezone);
  const actionError = detail.open.error ?? detail.close.error;

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title={show.event.title}
        back={{ to: '/admin/shows', label: 'Shows' }}
        actions={
          <>
            <ButtonLink variant="secondary" to={`/admin/shows/${show.id}/seats`}>
              Seat monitor
            </ButtonLink>
            <ButtonLink variant="secondary" to={`/admin/bookings?showId=${show.id}`}>
              Bookings
            </ButtonLink>
          </>
        }
      >
        <p className="flex flex-wrap items-center gap-3 text-projector-muted">
          <ShowStatusBadge status={show.status} />
          <span>{when}</span>
          <span>
            {show.venue.name}, {show.hall.name} · {show.format}
          </span>
        </p>
      </PageHeader>

      {show.cancellation && (
        <CancellationProgress cancellation={show.cancellation} timezone={show.venue.timezone} />
      )}

      <section
        aria-labelledby="sales-heading"
        className="flex flex-col gap-3 rounded-lg bg-house-900 p-5"
      >
        <h2 id="sales-heading" className="text-lg font-semibold">
          Sales
        </h2>
        <p className="text-sm text-projector-muted">
          {show.seats
            ? `${show.seats.booked} sold, ${show.seats.held} held, ${show.seats.blocked} blocked, ${show.seats.available} available of ${show.seats.total} seats. ${show.confirmedBookings} confirmed bookings.`
            : 'No seat inventory yet: it is created when sales open.'}
        </p>
        {show.canManage ? (
          <div className="flex flex-wrap gap-2">
            {canOpenSales(show.status) && (
              <Button disabled={detail.open.isPending} onClick={() => detail.open.mutate()}>
                {detail.open.isPending ? 'Opening…' : 'Open sales'}
              </Button>
            )}
            {canCloseSales(show.status) && (
              <Button
                variant="secondary"
                disabled={detail.close.isPending}
                onClick={() => detail.close.mutate()}
              >
                {detail.close.isPending ? 'Closing…' : 'Close sales'}
              </Button>
            )}
            {canCancel(show.status) && (
              <Button variant="secondary" onClick={() => setCancelling(true)}>
                Cancel show
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-projector-muted">You can view this show but not change it.</p>
        )}
        {actionError && <InlineAlert tone="danger" title={errorText(actionError)} />}
      </section>

      <ShowPricesCard
        show={show}
        saving={detail.prices.isPending}
        error={detail.prices.error}
        onSave={(prices, done) => detail.prices.mutate(prices, { onSuccess: done })}
      />

      {cancelling && (
        <CancelShowDialog
          title={`${show.event.title}, ${when}`}
          confirmedBookings={show.confirmedBookings}
          pending={detail.cancel.isPending}
          error={detail.cancel.error}
          onClose={() => {
            detail.cancel.reset();
            setCancelling(false);
          }}
          onConfirm={(body) =>
            detail.cancel.mutate(body, { onSuccess: () => setCancelling(false) })
          }
        />
      )}
    </section>
  );
}
