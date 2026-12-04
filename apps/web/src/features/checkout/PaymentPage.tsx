import { useMutation, useQuery } from '@tanstack/react-query';
import type { FakePaymentOutcome } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { bookingKeys, completeFakePayment, createPayment, fetchBooking } from '../../api/bookings';
import { ApiError } from '../../api/client';
import { Button, ButtonLink } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { QueryError } from '../../design-system/States';
import { formatDateTime } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { CheckoutFrame, DeadlineCountdown, PageSkeleton, PriceBreakdown } from './components';
import { errorText, STATUS_EXPLANATION } from './messages';
import { FakePaymentPanel, StripePaymentPanel } from './PaymentPanels';
import { clearPaymentKey, paymentKeyFor } from './storage';

/**
 * Payment step: creates (or, with the same Idempotency-Key, re-reads) the payment attempt and
 * shows the provider's UI. Whatever happens in the browser, the booking is confirmed only by
 * the server once the provider's webhook arrives; the pending page waits for that.
 */
export function PaymentPage() {
  const { bookingId = '' } = useParams();
  const navigate = useNavigate();
  const [attemptKey, setAttemptKey] = useState(() => paymentKeyFor(bookingId));
  const now = useNow();

  const booking = useQuery({
    queryKey: bookingKeys.detail(bookingId),
    queryFn: ({ signal }) => fetchBooking(bookingId, { signal }),
  });
  const payable =
    booking.data?.status === 'PENDING_PAYMENT' &&
    (booking.data.paymentDeadline === null || Date.parse(booking.data.paymentDeadline) > now);

  // POST with an Idempotency-Key: re-running it returns the same attempt, so it is safe as a
  // query. It runs once per attempt key and is never refetched in the background.
  const intent = useQuery({
    queryKey: bookingKeys.paymentIntent(bookingId, attemptKey),
    queryFn: () => createPayment(bookingId, attemptKey),
    enabled: payable,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const fake = useMutation({
    mutationFn: ({ paymentId, outcome }: { paymentId: string; outcome: FakePaymentOutcome }) =>
      completeFakePayment(paymentId, outcome),
    onSuccess: () => navigate(`/bookings/${bookingId}/pending`),
  });

  const retryWithNewAttempt = () => {
    clearPaymentKey(bookingId);
    setAttemptKey(paymentKeyFor(bookingId));
  };

  if (booking.isPending) {
    return (
      <CheckoutFrame title="Payment">
        <PageSkeleton label="Loading your booking" />
      </CheckoutFrame>
    );
  }
  if (booking.isError) {
    return (
      <CheckoutFrame title="Payment">
        <QueryError error={booking.error} onRetry={() => void booking.refetch()} />
      </CheckoutFrame>
    );
  }

  const detail = booking.data;
  if (detail.status === 'CONFIRMED') return <Navigate to={`/bookings/${bookingId}`} replace />;

  const header = (
    <>
      <h1 className="font-display text-5xl font-light tracking-[-0.015em]">Payment</h1>
      <p className="mt-2 text-ink-muted">
        {detail.show.eventTitle} · {formatDateTime(detail.show.startsAt, detail.show.timezone)} ·{' '}
        {detail.show.venueName}, {detail.show.hallName}
      </p>
      <p className="mt-1 text-sm text-ink-muted">
        Booking <span className="font-mono">{detail.bookingRef}</span> · Seats{' '}
        <span className="font-mono">{detail.seats.map((s) => s.label).join(', ')}</span>
      </p>
    </>
  );

  if (!payable) {
    const explanation =
      detail.status === 'PENDING_PAYMENT'
        ? 'The time to pay has run out. Your seats are being released.'
        : (STATUS_EXPLANATION[detail.status] ?? 'This booking can no longer be paid for.');
    return (
      <CheckoutFrame title="Payment">
        {header}
        <div className="mt-6">
          <InlineAlert
            tone="danger"
            title="This booking can't be paid for"
            action={<ButtonLink to={`/shows/${detail.show.id}`}>Choose seats again</ButtonLink>}
          >
            {explanation}
          </InlineAlert>
        </div>
      </CheckoutFrame>
    );
  }

  const intentError = intent.error instanceof ApiError ? intent.error : null;
  const returnUrl = `${window.location.origin}/bookings/${bookingId}/pending`;

  return (
    <CheckoutFrame title="Payment" wide>
      {header}
      {detail.paymentDeadline && (
        <div className="mt-3">
          <DeadlineCountdown deadline={detail.paymentDeadline} suffix="left to pay." />
        </div>
      )}
      <div className="mt-8 grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          {intent.isPending ? (
            <PageSkeleton label="Preparing your payment" />
          ) : intentError?.code === 'HOLD_EXPIRED' ? (
            <InlineAlert
              tone="danger"
              title="The time to pay has run out"
              action={<ButtonLink to={`/shows/${detail.show.id}`}>Choose seats again</ButtonLink>}
            >
              Your seats were released. Nothing was charged.
            </InlineAlert>
          ) : intent.isError ? (
            <InlineAlert
              tone="danger"
              title="The payment could not be started"
              action={
                <Button variant="secondary" onClick={retryWithNewAttempt}>
                  Try again
                </Button>
              }
            >
              {errorText(intent.error)}
            </InlineAlert>
          ) : intent.data.provider === 'FAKE' ? (
            <>
              <FakePaymentPanel
                amount={intent.data.amount}
                busy={fake.isPending}
                onComplete={(outcome) => fake.mutate({ paymentId: intent.data.paymentId, outcome })}
              />
              {fake.isError && <InlineAlert tone="danger" title={errorText(fake.error)} />}
            </>
          ) : intent.data.provider === 'STRIPE' &&
            intent.data.clientAction.type === 'SDK_CHECKOUT' &&
            intent.data.clientAction.clientSecret ? (
            <StripePaymentPanel
              publicKey={intent.data.clientAction.publicKey}
              clientSecret={intent.data.clientAction.clientSecret}
              amount={intent.data.amount}
              returnUrl={returnUrl}
            />
          ) : intent.data.clientAction.type === 'REDIRECT' ? (
            <Button onClick={() => window.location.assign(intent.data.clientAction.redirectUrl!)}>
              Continue to your bank
            </Button>
          ) : (
            <InlineAlert tone="danger" title="This payment method isn't supported here">
              Try again later, or contact support with booking {detail.bookingRef}.
            </InlineAlert>
          )}
        </div>
        <div className="rounded-lg bg-paper border border-line p-5">
          <PriceBreakdown price={detail} couponCode={detail.coupon?.code ?? null} />
        </div>
      </div>
    </CheckoutFrame>
  );
}
