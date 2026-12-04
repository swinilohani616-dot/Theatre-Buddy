import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoney } from '@theatre-buddy/contracts';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  bookingKeys,
  cancelBooking,
  confirmPaymentReturn,
  fetchLatestPayment,
} from '../../api/bookings';
import { ApiError } from '../../api/client';
import { Button, ButtonLink } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { QueryError } from '../../design-system/States';
import { useNow } from '../../lib/useNow';
import { CheckoutFrame, PageSkeleton } from './components';
import { errorText } from './messages';
import { PENDING_GIVE_UP_MS, PENDING_POLL_MS, pendingOutcome } from './pending';
import { cancelKeyFor, clearCancelKey, clearPaymentKey } from './storage';

/**
 * "Confirming your payment…": asks the server to check with the provider once (the customer
 * may have just returned from a bank page), then polls until the webhook has been processed.
 * The browser never decides that a booking is paid.
 */
export function PaymentPendingPage() {
  const { bookingId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [startedAt] = useState(() => Date.now());
  const now = useNow();
  const gaveUp = now - startedAt > PENDING_GIVE_UP_MS;

  // One provider status check on arrival; its answer seeds the poll below.
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    confirmPaymentReturn(bookingId)
      .then((status) => queryClient.setQueryData(bookingKeys.latestPayment(bookingId), status))
      .catch(() => undefined); // polling still finds out
  }, [bookingId, queryClient]);

  const latest = useQuery({
    queryKey: bookingKeys.latestPayment(bookingId),
    queryFn: ({ signal }) => fetchLatestPayment(bookingId, { signal }),
    refetchInterval: (query) =>
      query.state.data && pendingOutcome(query.state.data) !== 'waiting'
        ? false
        : gaveUp
          ? false
          : PENDING_POLL_MS,
  });
  const outcome = latest.data ? pendingOutcome(latest.data) : null;

  useEffect(() => {
    if (outcome === 'confirmed') {
      void queryClient.invalidateQueries({ queryKey: bookingKeys.detail(bookingId) });
      void queryClient.invalidateQueries({ queryKey: bookingKeys.mine });
      void navigate(`/bookings/${bookingId}`, { replace: true });
    }
  }, [outcome, bookingId, navigate, queryClient]);

  const release = useMutation({
    mutationFn: () => cancelBooking(bookingId, cancelKeyFor(bookingId)),
    onSuccess: async () => {
      clearCancelKey(bookingId);
      await queryClient.invalidateQueries({ queryKey: bookingKeys.detail(bookingId) });
      await queryClient.invalidateQueries({ queryKey: bookingKeys.mine });
      await navigate(`/bookings/${bookingId}`);
    },
  });

  const tryAgain = async () => {
    clearPaymentKey(bookingId);
    await navigate(`/bookings/${bookingId}/pay`);
  };

  let body;
  if (latest.isPending) {
    body = <PageSkeleton label="Checking your payment" />;
  } else if (latest.isError) {
    body =
      latest.error instanceof ApiError && latest.error.status === 404 ? (
        <InlineAlert
          title="No payment has been started for this booking"
          action={<ButtonLink to={`/bookings/${bookingId}/pay`}>Go to payment</ButtonLink>}
        />
      ) : (
        <QueryError error={latest.error} onRetry={() => void latest.refetch()} />
      );
  } else {
    const status = latest.data;
    switch (outcome) {
      case 'failed':
        body = (
          <InlineAlert
            tone="danger"
            title="Your payment didn't go through"
            action={
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => void tryAgain()}>Try again</Button>
                <Button
                  variant="secondary"
                  onClick={() => release.mutate()}
                  disabled={release.isPending}
                >
                  {release.isPending ? 'Releasing…' : 'Release seats'}
                </Button>
              </div>
            }
          >
            {status.failureMessage ?? 'The payment was not completed.'} Your seats are still
            reserved until the payment deadline. Nothing was charged.
            {release.isError && (
              <span className="block text-danger">{errorText(release.error)}</span>
            )}
          </InlineAlert>
        );
        break;
      case 'refunded':
        body = (
          <InlineAlert
            tone="danger"
            title="Your payment arrived too late, so it is being refunded"
            action={<ButtonLink to={`/bookings/${bookingId}`}>View booking</ButtonLink>}
          >
            The seats were no longer available when the payment came through.{' '}
            {formatMoney(status.amount)} is on its way back to you; refunds usually take 5–7 working
            days.
          </InlineAlert>
        );
        break;
      case 'expired':
        body = (
          <InlineAlert
            tone="danger"
            title="The time to pay ran out"
            action={<ButtonLink to={`/bookings/${bookingId}`}>View booking</ButtonLink>}
          >
            Your seats were released. Nothing was charged.
          </InlineAlert>
        );
        break;
      case 'cancelled':
        body = (
          <InlineAlert
            title="This booking was cancelled"
            action={<ButtonLink to={`/bookings/${bookingId}`}>View booking</ButtonLink>}
          />
        );
        break;
      case 'confirmed':
        body = <PageSkeleton label="Opening your tickets" />;
        break;
      default:
        body = gaveUp ? (
          <InlineAlert
            title="This is taking longer than usual"
            action={
              <Button variant="secondary" onClick={() => void latest.refetch()}>
                Check again
              </Button>
            }
          >
            Your bank is still confirming the payment. You will get an email as soon as your tickets
            are ready, and the booking will appear in My bookings.
          </InlineAlert>
        ) : (
          <div role="status" className="flex flex-col items-center gap-4 py-10 text-center">
            <span
              aria-hidden="true"
              className="size-10 animate-spin rounded-full border-4 border-line border-t-signal motion-reduce:animate-none"
            />
            <p className="font-semibold">
              Confirming your payment of {formatMoney(status.amount)}…
            </p>
            <p className="text-sm text-ink-muted">
              This usually takes a few seconds. Please don't close this page.
            </p>
          </div>
        );
    }
  }

  return (
    <CheckoutFrame title="Confirming payment">
      <h1 className="font-display text-5xl font-light tracking-[-0.015em]">
        Confirming your payment
      </h1>
      <div className="mt-6" aria-live="polite">
        {body}
      </div>
    </CheckoutFrame>
  );
}
