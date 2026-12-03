import { useQuery } from '@tanstack/react-query';
import { formatMoney, type QuoteResponse } from '@theatre-buddy/contracts';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { catalogKeys, fetchShow } from '../../api/catalog';
import { ApiError } from '../../api/client';
import { Button, ButtonLink } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { QueryError } from '../../design-system/States';
import { formatDateTime } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { remainingMs } from '../reservation/countdown';
import { CheckoutFrame, DeadlineCountdown, PageSkeleton, PriceBreakdown } from './components';
import { CouponField } from './CouponField';
import { useCheckout } from './useCheckout';

type Notice = { tone: 'danger' | 'neutral'; title: string; body?: string } | null;

/**
 * Checkout summary (docs/11 §9): the reserved seats, the server's price breakdown, an optional
 * coupon, the hold's countdown and "Pay". The total shown is the one sent back as
 * `quotedTotalMinor`, so a price change is caught by the server (409 PRICE_CHANGED).
 */
export function CheckoutPage() {
  const { holdId = '' } = useParams();
  const navigate = useNavigate();
  const checkout = useCheckout(holdId);
  const { hold, quote } = checkout;
  const showId = hold.data?.hold.showId;
  const show = useQuery({
    queryKey: catalogKeys.show(showId ?? ''),
    queryFn: ({ signal }) => fetchShow(showId!, { signal }),
    enabled: showId !== undefined,
  });
  const now = useNow();
  const [notice, setNotice] = useState<Notice>(null);
  const [holdEnded, setHoldEnded] = useState(false);

  if (hold.isPending) {
    return (
      <CheckoutFrame title="Checkout">
        <PageSkeleton label="Loading your checkout" />
      </CheckoutFrame>
    );
  }
  if (hold.isError) {
    const notFound = hold.error instanceof ApiError && hold.error.status === 404;
    return (
      <CheckoutFrame title="Checkout">
        {notFound ? (
          <InlineAlert tone="danger" title="We couldn't find this reservation">
            It may belong to another account.{' '}
            <Link to="/movies" className="underline">
              Find a show
            </Link>
          </InlineAlert>
        ) : (
          <QueryError error={hold.error} onRetry={() => void hold.refetch()} />
        )}
      </CheckoutFrame>
    );
  }

  const timedHold = hold.data;
  const backToShow = `/shows/${timedHold.hold.showId}`;
  const expired =
    holdEnded || timedHold.hold.status !== 'ACTIVE' || remainingMs(timedHold, now) === 0;

  if (timedHold.hold.status === 'CHECKOUT') {
    return (
      <CheckoutFrame title="Checkout">
        <InlineAlert
          title="These seats are already in checkout"
          action={<ButtonLink to="/bookings">Go to My bookings</ButtonLink>}
        >
          You started paying for them. Continue from your booking.
        </InlineAlert>
      </CheckoutFrame>
    );
  }
  if (expired) {
    return (
      <CheckoutFrame title="Checkout">
        <InlineAlert
          tone="danger"
          title="Your reservation has ended"
          action={<ButtonLink to={backToShow}>Choose seats again</ButtonLink>}
        >
          The seats were released. Nothing was charged.
        </InlineAlert>
      </CheckoutFrame>
    );
  }

  async function onPay(current: QuoteResponse) {
    setNotice(null);
    const outcome = await checkout.pay(current);
    switch (outcome.kind) {
      case 'booked':
        await navigate(
          outcome.confirmed
            ? `/bookings/${outcome.bookingId}`
            : `/bookings/${outcome.bookingId}/pay`,
        );
        return;
      case 'existing-booking':
        await navigate(`/bookings/${outcome.bookingId}/pay`);
        return;
      case 'hold-expired':
        setHoldEnded(true);
        return;
      case 'price-changed':
        setNotice({
          tone: 'neutral',
          title: 'The price changed',
          body: `It was ${formatMoney({ amountMinor: outcome.previousTotalMinor, currency: current.total.currency })}. Check the new total below, then pay again to confirm.`,
        });
        return;
      case 'error':
        setNotice({ tone: 'danger', title: outcome.message });
    }
  }

  const data = quote.data;
  const free = data?.total.amountMinor === 0;

  return (
    <CheckoutFrame title="Checkout">
      <Link to={backToShow} className="text-sm text-projector-muted underline">
        Back to seats
      </Link>
      <h1 className="mt-2 font-display text-3xl font-bold">Checkout</h1>
      {show.data && (
        <p className="mt-2 text-projector-muted">
          {show.data.event.title} · {formatDateTime(show.data.startsAt, show.data.venue.timezone)} ·{' '}
          {show.data.venue.name}, {show.data.hall.name}
        </p>
      )}
      <div className="mt-3">
        <DeadlineCountdown
          deadline={timedHold.hold.expiresAt}
          offsetMs={timedHold.offsetMs}
          suffix="left to complete your booking."
        />
      </div>

      <div className="mt-8 flex flex-col gap-6 rounded-lg bg-house-900 p-5">
        {quote.isPending ? (
          <PageSkeleton label="Pricing your seats" />
        ) : quote.isError && !data ? (
          <QueryError error={quote.error} onRetry={() => void quote.refetch()} />
        ) : data ? (
          <>
            <div>
              <h2 className="font-display text-xl font-bold">Your seats</h2>
              <ul className="mt-3 flex flex-col gap-1">
                {data.lines.map((line) => (
                  <li key={line.seatId} className="flex justify-between gap-4 text-sm">
                    <span>
                      <span className="font-semibold">{line.label}</span>{' '}
                      <span className="text-projector-muted">{line.category}</span>
                    </span>
                    <span className="tabular">{formatMoney(line.price)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <CouponField
              applied={checkout.couponCode}
              outcome={data.coupon}
              checking={quote.isFetching}
              onApply={checkout.applyCoupon}
              onRemove={checkout.removeCoupon}
            />
            <PriceBreakdown
              price={data}
              couponCode={data.coupon?.applied ? data.coupon.code : null}
            />
            {notice && (
              <InlineAlert tone={notice.tone} title={notice.title}>
                {notice.body}
              </InlineAlert>
            )}
            <Button
              onClick={() => void onPay(data)}
              disabled={checkout.paying || quote.isFetching}
              className="py-3 text-base"
            >
              {checkout.paying
                ? 'Booking…'
                : free
                  ? 'Confirm booking'
                  : `Pay ${formatMoney(data.total)}`}
            </Button>
            <p className="text-xs text-projector-muted">
              {free
                ? 'Nothing to pay: your tickets are issued straight away.'
                : 'Prices include taxes. You will pay on the next step.'}
            </p>
          </>
        ) : null}
      </div>
    </CheckoutFrame>
  );
}
