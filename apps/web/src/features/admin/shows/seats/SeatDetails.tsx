import { Link } from 'react-router';
import { formatDateTime } from '../../../../lib/format';
import { BLOCK_REASON_LABEL } from '../model';
import type { SeatInspection } from './monitor-model';

/** Who holds, booked or blocked the seat last clicked. */
export function SeatDetails({
  inspection,
  timezone,
}: {
  inspection: SeatInspection | null;
  timezone: string;
}) {
  if (!inspection) {
    return (
      <p className="text-sm text-projector-muted">
        Click a seat to see who holds or booked it. Click several to block or unblock them.
      </p>
    );
  }
  const { seat } = inspection;
  return (
    <section aria-label={`Seat ${seat.label}`} className="flex flex-col gap-1 text-sm">
      <h2 className="text-lg font-semibold">
        Seat {seat.label}{' '}
        <span className="text-sm font-normal text-projector-muted">{seat.categoryName}</span>
      </h2>
      {inspection.kind === 'available' && <p>Available</p>}
      {inspection.kind === 'unsellable' && <p>Not for sale in this layout</p>}
      {inspection.kind === 'loading' && <p className="text-projector-muted">Loading details…</p>}
      {inspection.kind === 'occupied' && (
        <OccupiedDetails inspection={inspection} timezone={timezone} />
      )}
    </section>
  );
}

function OccupiedDetails({
  inspection,
  timezone,
}: {
  inspection: Extract<SeatInspection, { kind: 'occupied' }>;
  timezone: string;
}) {
  const { detail } = inspection;
  switch (detail.state) {
    case 'H':
      return (
        <>
          <p>
            {detail.holdStatus === 'CHECKOUT' ? 'Being paid for' : 'Held by a customer'} until{' '}
            {formatDateTime(detail.heldUntil, timezone)}
          </p>
          {detail.customerEmail && <p className="text-projector-muted">{detail.customerEmail}</p>}
          {detail.bookingId && detail.bookingRef && (
            <p>
              Booking{' '}
              <Link
                to={`/admin/bookings/${detail.bookingId}`}
                className="text-signal-text hover:underline"
              >
                {detail.bookingRef}
              </Link>
            </p>
          )}
        </>
      );
    case 'B':
      return (
        <>
          <p>
            Booked:{' '}
            <Link
              to={`/admin/bookings/${detail.bookingId}`}
              className="text-signal-text hover:underline"
            >
              {detail.bookingRef}
            </Link>
          </p>
          <p className="text-projector-muted">{detail.customerEmail}</p>
        </>
      );
    case 'X':
      return (
        <>
          <p>Blocked: {BLOCK_REASON_LABEL[detail.reason]}</p>
          {detail.note && <p className="text-projector-muted">“{detail.note}”</p>}
          <p className="text-projector-muted">
            Since {formatDateTime(detail.blockedAt, timezone)}
            {detail.blockedBy && ` by ${detail.blockedBy}`}
          </p>
        </>
      );
  }
}
