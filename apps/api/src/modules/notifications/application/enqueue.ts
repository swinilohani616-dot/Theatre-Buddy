import type { TxClient } from '../../reservations/index.js';

export const BOOKING_CONFIRMATION_TEMPLATE = 'BOOKING_CONFIRMATION';

/**
 * Queues the booking confirmation email in the confirmation transaction. UNIQUE
 * (booking_id, template) makes this happen at most once per booking, however often the
 * confirmation is replayed (duplicate webhooks, reconciliation, late payments).
 */
export async function enqueueBookingConfirmationEmail(
  client: TxClient,
  bookingId: string,
): Promise<boolean> {
  const result = await client.query(
    `INSERT INTO notification_log (channel, template, booking_id)
     VALUES ('EMAIL', $2, $1)
     ON CONFLICT (booking_id, template) DO NOTHING`,
    [bookingId, BOOKING_CONFIRMATION_TEMPLATE],
  );
  return (result.rowCount ?? 0) > 0;
}

export const SHOW_CANCELLED_TEMPLATE = 'SHOW_CANCELLED';

/**
 * Queues the "show cancelled" email in the transaction that refunds the booking (Phase 8B).
 * Once per booking, like the confirmation.
 */
export async function enqueueShowCancelledEmail(
  client: TxClient,
  bookingId: string,
): Promise<boolean> {
  const result = await client.query(
    `INSERT INTO notification_log (channel, template, booking_id)
     VALUES ('EMAIL', $2, $1)
     ON CONFLICT (booking_id, template) DO NOTHING`,
    [bookingId, SHOW_CANCELLED_TEMPLATE],
  );
  return (result.rowCount ?? 0) > 0;
}
