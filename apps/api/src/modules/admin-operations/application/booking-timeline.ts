import { formatMoney, type AdminBookingDetail } from '@theatre-buddy/contracts';

type Entry = AdminBookingDetail['timeline'][number];
type Detail = Omit<AdminBookingDetail, 'timeline'>;

export interface AuditRow {
  created_at: Date;
  action: string;
  actor_email: string | null;
  after: Record<string, unknown> | null;
}

const AUDIT_TITLES: Record<string, string> = {
  'booking.refund': 'Refunded by an admin',
  'booking.refund.show_cancelled': 'Refunded because the show was cancelled',
};

/**
 * The booking's story, oldest first: lifecycle facts from the booking, payment, refund and
 * ticket rows, merged with the audit log's records for the booking (admin actions, with who
 * did them, and the worker's refunds).
 */
export function buildTimeline(
  detail: Detail,
  createdAt: Date,
  audit: readonly AuditRow[],
): Entry[] {
  const entries: Entry[] = [
    {
      at: createdAt.toISOString(),
      kind: 'BOOKING',
      title: 'Booking created',
      detail: `${detail.seats.length} seats, ${formatMoney(detail.total)}`,
      actorEmail: detail.customer.email,
    },
  ];
  for (const payment of detail.payments) {
    entries.push({
      at: payment.createdAt,
      kind: 'PAYMENT',
      title: `Payment started (${payment.provider})`,
      detail: formatMoney(payment.amount),
      actorEmail: null,
    });
    if (payment.succeededAt) {
      entries.push({
        at: payment.succeededAt,
        kind: 'PAYMENT',
        title: 'Payment succeeded',
        detail: formatMoney(payment.amount),
        actorEmail: null,
      });
    } else if (payment.status === 'FAILED' || payment.status === 'CANCELLED') {
      entries.push({
        at: payment.createdAt,
        kind: 'PAYMENT',
        title: `Payment ${payment.status.toLowerCase()}`,
        detail: payment.failureMessage,
        actorEmail: null,
      });
    }
  }
  if (detail.confirmedAt) {
    entries.push({
      at: detail.confirmedAt,
      kind: 'BOOKING',
      title: 'Booking confirmed, tickets issued',
      detail: null,
      actorEmail: null,
    });
  }
  for (const refund of detail.refunds) {
    entries.push({
      at: refund.createdAt,
      kind: 'REFUND',
      title: `Refund requested (${refund.reason.toLowerCase().replaceAll('_', ' ')})`,
      detail: formatMoney(refund.amount),
      actorEmail: null,
    });
    if (refund.succeededAt) {
      entries.push({
        at: refund.succeededAt,
        kind: 'REFUND',
        title: 'Refund completed',
        detail: formatMoney(refund.amount),
        actorEmail: null,
      });
    } else if (refund.status === 'FAILED') {
      entries.push({
        at: refund.createdAt,
        kind: 'REFUND',
        title: 'Refund failed',
        detail: refund.failureMessage,
        actorEmail: null,
      });
    }
  }
  for (const ticket of detail.tickets) {
    for (const scan of ticket.scans) {
      entries.push({
        at: scan.scannedAt,
        kind: 'TICKET',
        title: `Ticket ${ticket.seatLabel} scanned: ${scan.result.toLowerCase().replaceAll('_', ' ')}`,
        detail: `Device ${scan.deviceId}`,
        actorEmail: null,
      });
    }
  }
  for (const record of audit) {
    const reason = typeof record.after?.reason === 'string' ? record.after.reason : null;
    entries.push({
      at: record.created_at.toISOString(),
      kind: 'ADMIN',
      title: AUDIT_TITLES[record.action] ?? record.action,
      detail: reason,
      actorEmail: record.actor_email,
    });
  }
  return entries.sort((a, b) => a.at.localeCompare(b.at));
}
