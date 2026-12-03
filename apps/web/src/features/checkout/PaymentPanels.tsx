import { formatMoney, type FakePaymentOutcome, type Money } from '@theatre-buddy/contracts';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { Skeleton } from '../../design-system/Skeleton';
import { loadStripe, type StripeClient, type StripeElements } from './stripe-loader';

/**
 * The FAKE provider's page (development only): it simulates what a customer does on a real
 * payment page. The result still arrives as a signed webhook, exactly as in production.
 */
export function FakePaymentPanel({
  amount,
  busy,
  onComplete,
}: {
  amount: Money;
  busy: boolean;
  onComplete: (outcome: FakePaymentOutcome) => void;
}) {
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-dashed border-aisle/70 p-5">
      <p className="text-xs font-semibold tracking-wide text-aisle uppercase">
        Test payment (development only)
      </p>
      <p className="text-sm text-projector-muted">
        No real money moves. Choose what the simulated payment provider should do with{' '}
        <span className="font-semibold text-projector">{formatMoney(amount)}</span>.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => onComplete('SUCCEED')} disabled={busy}>
          {busy ? 'Paying…' : 'Pay successfully'}
        </Button>
        <Button variant="secondary" onClick={() => onComplete('DECLINE')} disabled={busy}>
          Decline the card
        </Button>
      </div>
    </div>
  );
}

/**
 * Stripe Payment Element (PAYMENT_PROVIDER=STRIPE). Stripe confirms the payment in the
 * browser (3-D Secure included) and then returns to `returnUrl`, our pending page; the
 * booking is confirmed only by the server, from Stripe's webhook.
 */
export function StripePaymentPanel({
  publicKey,
  clientSecret,
  amount,
  returnUrl,
}: {
  publicKey: string;
  clientSecret: string;
  amount: Money;
  returnUrl: string;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [stripe, setStripe] = useState<{ client: StripeClient; elements: StripeElements } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | undefined;
    loadStripe()
      .then((factory) => {
        if (cancelled || !mountRef.current) return;
        const client = factory(publicKey);
        const elements = client.elements({ clientSecret, appearance: { theme: 'night' } });
        const element = elements.create('payment');
        element.mount(mountRef.current);
        destroy = () => element.destroy();
        setStripe({ client, elements });
      })
      .catch(() => {
        if (!cancelled) setError('The payment form could not be loaded. Check your connection.');
      });
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [publicKey, clientSecret]);

  async function onPay() {
    if (!stripe) return;
    setSubmitting(true);
    setError(null);
    const result = await stripe.client.confirmPayment({
      elements: stripe.elements,
      confirmParams: { return_url: returnUrl },
    });
    // On success the browser has already left for return_url; we only get here on errors.
    setSubmitting(false);
    if (result.error) setError(result.error.message ?? 'The payment did not go through.');
  }

  return (
    <div className="flex flex-col gap-4">
      {!stripe && !error && <Skeleton className="h-40 w-full" />}
      <div ref={mountRef} />
      {error && <InlineAlert tone="danger" title={error} />}
      <Button onClick={() => void onPay()} disabled={!stripe || submitting}>
        {submitting ? 'Paying…' : `Pay ${formatMoney(amount)}`}
      </Button>
    </div>
  );
}
