import { formatMoney, type BookingStatus, type Money } from '@theatre-buddy/contracts';
import type { ReactNode } from 'react';
import { Skeleton } from '../../design-system/Skeleton';
import { formatCountdown } from '../reservation/countdown';
import { useNow } from '../../lib/useNow';
import { STATUS_LABEL } from './messages';

export interface Breakdown {
  subtotal: Money;
  discount: Money;
  fees: Money;
  tax: Money;
  total: Money;
}

/** Subtotal, discount, fee, tax and total, as computed by the server. */
export function PriceBreakdown({
  price,
  couponCode,
}: {
  price: Breakdown;
  couponCode?: string | null;
}) {
  const row = (label: string, money: Money, negative = false) => (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-projector-muted">{label}</dt>
      <dd className="tabular">
        {negative ? '−' : ''}
        {formatMoney(money)}
      </dd>
    </div>
  );
  return (
    <dl className="flex flex-col gap-2" aria-label="Price breakdown">
      {row('Tickets', price.subtotal)}
      {price.discount.amountMinor > 0 &&
        row(couponCode ? `Discount (${couponCode})` : 'Discount', price.discount, true)}
      {row('Convenience fee', price.fees)}
      {row('Taxes', price.tax)}
      <div className="mt-1 flex justify-between gap-4 border-t border-house-800 pt-3 font-semibold">
        <dt>Total</dt>
        <dd className="tabular text-lg">{formatMoney(price.total)}</dd>
      </div>
    </dl>
  );
}

const CHIP_TONES: Record<BookingStatus, string> = {
  PENDING_PAYMENT: 'border-aisle text-aisle',
  CONFIRMED: 'border-success text-success',
  EXPIRED: 'border-house-600 text-projector-muted',
  FAILED: 'border-danger text-danger',
  CANCELLED: 'border-house-600 text-projector-muted',
  REFUND_PENDING: 'border-aisle text-aisle',
  REFUNDED: 'border-house-600 text-projector-muted',
};

export function BookingStatusChip({ status }: { status: BookingStatus }) {
  return (
    <span
      className={`inline-block rounded-sm border px-2 py-0.5 text-xs font-semibold ${CHIP_TONES[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Milliseconds left until `deadline` (ISO), adjusted by the server clock offset. Never negative. */
export function msUntil(deadline: string, now: number, offsetMs = 0): number {
  return Math.max(0, Date.parse(deadline) - (now + offsetMs));
}

/** "6:42 left to pay" with a timer role, re-rendering every second. */
export function DeadlineCountdown({
  deadline,
  offsetMs = 0,
  suffix,
}: {
  deadline: string;
  offsetMs?: number;
  suffix: string;
}) {
  const now = useNow();
  const left = msUntil(deadline, now, offsetMs);
  return (
    <p className="text-sm text-projector-muted">
      <span
        role="timer"
        aria-live="off"
        aria-label={`${formatCountdown(left)} left`}
        className={`tabular font-semibold ${left < 60_000 ? 'text-danger' : 'text-projector'}`}
      >
        {formatCountdown(left)}
      </span>{' '}
      {suffix}
    </p>
  );
}

/** Loading placeholder for a checkout page. */
export function PageSkeleton({ label }: { label: string }) {
  return (
    <div aria-label={label} className="space-y-3">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

/** Page frame shared by the checkout screens. */
export function CheckoutFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-3xl px-6 py-10">
      <title>{`${title} – Theatre Buddy`}</title>
      {children}
    </section>
  );
}
