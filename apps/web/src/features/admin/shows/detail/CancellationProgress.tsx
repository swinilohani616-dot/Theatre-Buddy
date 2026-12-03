import type { ShowCancellation } from '@theatre-buddy/contracts';
import { formatDateTime } from '../../../../lib/format';

/** The mass refund of a cancelled show, as the worker works through it. */
export function CancellationProgress({
  cancellation,
  timezone,
}: {
  cancellation: ShowCancellation;
  timezone: string;
}) {
  const done = cancellation.status === 'DONE';
  const total = cancellation.bookingsProcessed + cancellation.bookingsRemaining;
  return (
    <section
      aria-labelledby="cancellation-heading"
      className="flex flex-col gap-3 rounded-lg border-l-4 border-danger/70 bg-house-900 p-5"
    >
      <h2 id="cancellation-heading" className="text-lg font-semibold">
        {done ? 'Show cancelled, refunds done' : 'Cancelling: refunding customers…'}
      </h2>
      <p className="text-sm text-projector-muted">
        “{cancellation.reason}”, {formatDateTime(cancellation.requestedAt, timezone)}.{' '}
        {cancellation.notifyCustomers ? 'Customers are emailed.' : 'Customers are not emailed.'}
      </p>
      {total > 0 && (
        <progress
          className="w-full accent-aisle"
          max={total}
          value={cancellation.bookingsProcessed}
          aria-label="Bookings refunded"
        />
      )}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3" role="status">
        {[
          ['Bookings processed', cancellation.bookingsProcessed],
          ['Bookings remaining', cancellation.bookingsRemaining],
          ['Refunds succeeded', cancellation.refunds.succeeded],
          ['Refunds pending', cancellation.refunds.pending],
          ['Refunds failed', cancellation.refunds.failed],
          ['Reservations released', cancellation.holdsReleased],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-projector-muted">{label}</dt>
            <dd
              className={`tabular text-lg font-semibold ${
                label === 'Refunds failed' && Number(value) > 0 ? 'text-danger' : ''
              }`}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {cancellation.lastError && (
        <p className="text-sm text-danger">Last problem: {cancellation.lastError}</p>
      )}
    </section>
  );
}
