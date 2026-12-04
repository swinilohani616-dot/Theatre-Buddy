import { useQuery } from '@tanstack/react-query';
import type { BookingDetail, TicketListItem } from '@theatre-buddy/contracts';
import { fetchTicketQr } from '../../api/bookings';
import { Skeleton } from '../../design-system/Skeleton';
import { formatDateTime } from '../../lib/format';

const TICKET_STATUS_TEXT: Record<TicketListItem['status'], string> = {
  VALID: 'Valid',
  USED: 'Used',
  VOID: 'Cancelled',
};

/** An SVG blob as a `data:` URL (no object URL to revoke later). */
async function svgDataUrl(blob: Blob): Promise<string> {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await blob.text())}`;
}

/** "E17" → row "E", seat "17"; labels that don't follow the pattern stay whole. */
export function splitSeatLabel(label: string): { row: string; seat: string } | null {
  const match = /^([A-Za-z]+)(\d+)$/.exec(label);
  return match ? { row: match[1]!, seat: match[2]! } : null;
}

/**
 * One ticket as a stub on the stage colour: film, show time, seat, row and booking reference
 * in mono (ticket data), a perforation, and the entry QR on a bone panel. The QR image is
 * owner-only, so it is fetched with the access token and shown as a `data:` URL rather than a
 * bare `<img src>` (which would not be authenticated).
 */
export function TicketCard({
  ticket,
  booking,
}: {
  ticket: TicketListItem;
  booking: Pick<BookingDetail, 'bookingRef' | 'show'>;
}) {
  const qr = useQuery({
    queryKey: ['ticket-qr', ticket.ticketId],
    queryFn: async ({ signal }) => svgDataUrl(await fetchTicketQr(ticket.ticketId, { signal })),
    staleTime: Infinity,
    enabled: ticket.status !== 'VOID',
  });
  const url = qr.data ?? null;
  const parts = splitSeatLabel(ticket.seatLabel);
  const voided = ticket.status === 'VOID';

  return (
    <li
      aria-label={`Ticket for seat ${ticket.seatLabel}`}
      className="relative flex flex-col overflow-hidden rounded-lg bg-stage text-bone ring-1 ring-gold/30 sm:flex-row"
    >
      <div className={`flex flex-1 flex-col gap-4 p-5 sm:p-6 ${voided ? 'opacity-60' : ''}`}>
        <div className="flex items-start justify-between gap-3">
          <p className="font-display text-3xl leading-tight font-light">
            {booking.show.eventTitle}
          </p>
          <p
            className={`shrink-0 rounded-sm border px-2 py-0.5 text-xs font-semibold ${
              ticket.status === 'VALID'
                ? 'border-success-bright text-success-bright'
                : 'border-stage-line text-bone-muted'
            }`}
          >
            {TICKET_STATUS_TEXT[ticket.status]}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
          <div>
            <dt className="font-ui text-xs text-bone-muted">Seat</dt>
            <dd className="font-mono text-3xl leading-none font-medium text-gold-soft">
              {ticket.seatLabel}
            </dd>
          </div>
          <div>
            <dt className="font-ui text-xs text-bone-muted">Row</dt>
            <dd className="font-mono text-3xl leading-none font-medium text-gold-soft">
              {parts?.row ?? '–'}
            </dd>
          </div>
          <div>
            <dt className="font-ui text-xs text-bone-muted">Class</dt>
            <dd className="text-sm leading-tight">{ticket.category}</dd>
          </div>
          <div className="col-span-2">
            <dt className="font-ui text-xs text-bone-muted">Show</dt>
            <dd className="font-mono text-sm">
              {formatDateTime(booking.show.startsAt, booking.show.timezone)}
            </dd>
          </div>
          <div>
            <dt className="font-ui text-xs text-bone-muted">Booking ref</dt>
            <dd className="font-mono text-sm">{booking.bookingRef}</dd>
          </div>
        </dl>
        <p className="text-sm text-bone-muted">
          {booking.show.venueName}, {booking.show.hallName}
        </p>
      </div>

      {/* The perforation, with a notch cut out of each end. */}
      <div
        aria-hidden="true"
        className="relative mx-5 border-t border-dashed border-gold/40 sm:mx-0 sm:my-5 sm:border-t-0 sm:border-l"
      >
        <span className="absolute top-1/2 -left-8 size-6 -translate-y-1/2 rounded-full bg-canvas sm:-top-8 sm:left-1/2 sm:-translate-x-1/2 sm:translate-y-0" />
        <span className="absolute top-1/2 -right-8 size-6 -translate-y-1/2 rounded-full bg-canvas sm:top-auto sm:right-auto sm:-bottom-8 sm:left-1/2 sm:-translate-x-1/2 sm:translate-y-0" />
      </div>

      <div className="flex items-center justify-center p-5 sm:p-6">
        <div className="flex size-44 items-center justify-center rounded-md bg-white p-2 text-night">
          {voided ? (
            <p className="p-2 text-center text-sm">This ticket is no longer valid.</p>
          ) : url ? (
            <img
              src={url}
              alt={`Entry QR code for seat ${ticket.seatLabel}`}
              className="size-full bg-white p-1"
            />
          ) : qr.isError ? (
            <p role="alert" className="p-2 text-center text-sm text-danger">
              The QR code couldn't be loaded.{' '}
              <button type="button" className="underline" onClick={() => void qr.refetch()}>
                Try again
              </button>
            </p>
          ) : (
            <div aria-label={`Loading the QR code for ${ticket.seatLabel}`}>
              <Skeleton className="size-40" />
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
