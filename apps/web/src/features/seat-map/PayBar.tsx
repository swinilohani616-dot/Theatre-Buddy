import { formatMoney } from '@theatre-buddy/contracts';
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { Button } from '../../design-system/Button';
import { InlineAlert } from '../../design-system/InlineAlert';
import { groupLabel, type SelectionSummary } from './selection';
import { seatsText } from './SelectionPanel';

/**
 * The seat page's fixed bottom bar, shown once seats are chosen (and while they are
 * reserved). A spacer of the same height keeps the end of the page reachable above it.
 */
export function PayBar({ children }: { children: ReactNode }) {
  return (
    <>
      <div aria-hidden="true" className="h-56 sm:h-32" />
      <motion.section
        aria-label="Your booking"
        className="glass fixed inset-x-0 bottom-0 z-20 border-t border-line"
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        <div aria-hidden="true" className="rule-gold absolute inset-x-0 top-0" />
        <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6">{children}</div>
      </motion.section>
    </>
  );
}

/**
 * "3 seats · F7–F9 · Pay ₹1,050": paying first reserves the seats (they are held for the
 * customer during checkout), then the bar shows the hold's countdown.
 */
export function SelectionBar({
  summary,
  target,
  busy,
  reserving,
  error,
  onPay,
}: {
  summary: SelectionSummary;
  /** The "How many seats?" answer, if any. */
  target: number | null;
  /** The button is unavailable (reserving, or the current hold is still loading). */
  busy: boolean;
  reserving: boolean;
  error: string | null;
  onPay: () => void;
}) {
  const count = summary.seats.length;
  const missing = target ? target - count : 0;
  const hint =
    missing > 0
      ? `Pick ${missing} more ${missing === 1 ? 'seat' : 'seats'} for your group of ${target}.`
      : summary.seats.length > 1 && !summary.together
        ? `In ${summary.groups.length} separate groups. Next, we hold them while you check out.`
        : 'Next, we hold your seats while you check out.';
  return (
    <div className="flex flex-col gap-2">
      {error && <InlineAlert tone="danger" title={error} />}
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-ui font-medium">
            {seatsText(count)}{' '}
            <span aria-hidden="true" className="text-gold">
              ·
            </span>{' '}
            <span className="font-mono text-sm text-gold-soft">
              {summary.groups.map(groupLabel).join(', ')}
            </span>
          </p>
          <p className="text-sm text-ink-muted">{hint}</p>
        </div>
        <Button className="shrink-0 px-8 py-3 text-base" size="lg" onClick={onPay} disabled={busy}>
          {reserving ? (
            'Reserving…'
          ) : summary.total ? (
            <>
              Pay <span className="tabular">{formatMoney(summary.total)}</span>
            </>
          ) : (
            'Reserve seats'
          )}
        </Button>
      </div>
    </div>
  );
}
