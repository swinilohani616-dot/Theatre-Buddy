import { useQuery } from '@tanstack/react-query';
import type { TicketListItem } from '@theatre-buddy/contracts';
import { fetchTicketQr } from '../../api/bookings';
import { Skeleton } from '../../design-system/Skeleton';

const TICKET_STATUS_TEXT: Record<TicketListItem['status'], string> = {
  VALID: 'Valid',
  USED: 'Used',
  VOID: 'Cancelled',
};

/** An SVG blob as a `data:` URL (no object URL to revoke later). */
async function svgDataUrl(blob: Blob): Promise<string> {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await blob.text())}`;
}

/**
 * One ticket with its QR code. The image is owner-only, so it is fetched with the access token
 * and shown as a `data:` URL rather than a bare `<img src>` (which would not be authenticated).
 */
export function TicketCard({ ticket }: { ticket: TicketListItem }) {
  const qr = useQuery({
    queryKey: ['ticket-qr', ticket.ticketId],
    queryFn: async ({ signal }) => svgDataUrl(await fetchTicketQr(ticket.ticketId, { signal })),
    staleTime: Infinity,
    enabled: ticket.status !== 'VOID',
  });
  const url = qr.data ?? null;

  return (
    <li className="flex flex-col items-center gap-3 rounded-lg bg-house-900 p-4">
      <p className="font-display text-2xl font-bold">{ticket.seatLabel}</p>
      <p className="text-sm text-projector-muted">
        {ticket.category} · {TICKET_STATUS_TEXT[ticket.status]}
      </p>
      {ticket.status === 'VOID' ? (
        <p className="text-sm text-projector-muted">This ticket is no longer valid.</p>
      ) : url ? (
        <img
          src={url}
          alt={`Entry QR code for seat ${ticket.seatLabel}`}
          className="size-48 rounded-sm bg-white p-1"
        />
      ) : qr.isError ? (
        <p role="alert" className="text-sm text-danger">
          The QR code couldn't be loaded.{' '}
          <button type="button" className="underline" onClick={() => void qr.refetch()}>
            Try again
          </button>
        </p>
      ) : (
        <div aria-label={`Loading the QR code for ${ticket.seatLabel}`}>
          <Skeleton className="size-48" />
        </div>
      )}
    </li>
  );
}
