import { formatMoney, type AdminBookingDetail } from '@theatre-buddy/contracts';
import type { ReactNode } from 'react';
import { formatDateTime } from '../../../../lib/format';

/** The read-only parts of the admin booking page. */

function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = `section-${title.toLowerCase().replaceAll(' ', '-')}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-lg bg-house-900 p-5">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

const None = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-projector-muted">{children}</p>
);

export function SeatsAndAmounts({ booking }: { booking: AdminBookingDetail }) {
  const lines: [string, AdminBookingDetail['total']][] = [
    ['Tickets', booking.subtotal],
    [booking.couponCode ? `Discount (${booking.couponCode})` : 'Discount', booking.discount],
    ['Booking fee', booking.fees],
    ['Tax', booking.tax],
  ];
  return (
    <Card title="Seats and amounts">
      <ul className="text-sm">
        {booking.seats.map((s) => (
          <li key={s.seatId} className="flex justify-between gap-3">
            <span>
              {s.label} · {s.category}
              {s.status === 'RELEASED' && <span className="text-projector-muted"> (released)</span>}
            </span>
            <span className="tabular">{formatMoney(s.price)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 border-t border-house-800 pt-3 text-sm">
        {lines.map(([label, money]) => (
          <div key={label} className="contents">
            <dt className="text-projector-muted">{label}</dt>
            <dd className="tabular text-right">{formatMoney(money)}</dd>
          </div>
        ))}
        <dt className="font-semibold">Total</dt>
        <dd className="tabular text-right font-semibold">{formatMoney(booking.total)}</dd>
      </dl>
    </Card>
  );
}

export function Payments({ booking, tz }: { booking: AdminBookingDetail; tz: string }) {
  return (
    <Card title="Payments and refunds">
      {booking.payments.length === 0 ? (
        <None>No payment attempts.</None>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {booking.payments.map((p) => (
            <li key={p.id}>
              <span className="font-semibold">{p.status.replaceAll('_', ' ').toLowerCase()}</span>{' '}
              {formatMoney(p.amount)} via {p.provider} · {formatDateTime(p.createdAt, tz)}
              {p.providerPaymentId && (
                <span className="block font-mono text-xs text-projector-muted">
                  {p.providerPaymentId}
                </span>
              )}
              {p.failureMessage && <span className="block text-danger">{p.failureMessage}</span>}
            </li>
          ))}
        </ul>
      )}
      {booking.refunds.length > 0 && (
        <ul
          aria-label="Refunds"
          className="flex flex-col gap-2 border-t border-house-800 pt-3 text-sm"
        >
          {booking.refunds.map((r) => (
            <li key={r.id}>
              Refund {formatMoney(r.amount)}:{' '}
              <span className={r.status === 'FAILED' ? 'text-danger' : 'font-semibold'}>
                {r.status.toLowerCase()}
              </span>{' '}
              ({r.reason.replaceAll('_', ' ').toLowerCase()}) · {formatDateTime(r.createdAt, tz)}
              {r.failureMessage && <span className="block text-danger">{r.failureMessage}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function Tickets({ booking, tz }: { booking: AdminBookingDetail; tz: string }) {
  return (
    <Card title="Tickets">
      {booking.tickets.length === 0 ? (
        <None>No tickets issued.</None>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {booking.tickets.map((t) => (
            <li key={t.id}>
              {t.seatLabel} · <span className="font-mono">{t.ticketCode}</span> ·{' '}
              <span className={t.status === 'VOID' ? 'text-danger' : 'font-semibold'}>
                {t.status.toLowerCase()}
              </span>
              {t.scans.length > 0 && (
                <ul className="ml-4 text-xs text-projector-muted">
                  {t.scans.map((s, i) => (
                    <li key={i}>
                      Scan: {s.result.replaceAll('_', ' ').toLowerCase()} at{' '}
                      {formatDateTime(s.scannedAt, tz)} ({s.deviceId})
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function Timeline({ booking, tz }: { booking: AdminBookingDetail; tz: string }) {
  return (
    <Card title="Timeline">
      {booking.timeline.length === 0 ? (
        <None>Nothing recorded yet.</None>
      ) : (
        <ol className="flex flex-col gap-2 border-l border-house-600 pl-4 text-sm">
          {booking.timeline.map((entry, i) => (
            <li key={i}>
              <span className="text-xs text-projector-muted">{formatDateTime(entry.at, tz)}</span>
              <span className="block font-semibold">{entry.title}</span>
              {entry.detail && <span className="block text-projector-muted">{entry.detail}</span>}
              {entry.actorEmail && (
                <span className="block text-xs text-projector-muted">by {entry.actorEmail}</span>
              )}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
