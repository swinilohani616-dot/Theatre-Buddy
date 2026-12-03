import type { WebhookAck } from '@theatre-buddy/contracts';
import type pg from 'pg';
import type { ProviderEvent, PaymentProvider } from '../providers/payment-provider.interface.js';
import { recordPaymentStatus, type PaymentDeps } from './record-payment-status.js';
import { recordRefundEvent } from './refunds.js';

/** Channel the worker LISTENs on to process new inbox rows at once (the poll is the safety net). */
export const PAYMENT_WEBHOOKS_CHANNEL = 'payment_webhooks';

/** The stored, provider-agnostic event (ProviderEvent without the raw payload). */
export type StoredEvent = Omit<ProviderEvent, 'payload' | 'occurredAt'> & { occurredAt: string };

/**
 * POST /payments/webhooks/{provider} (docs/04 §9): verify the signature over the raw body,
 * store the event in the durable inbox and return. The UNIQUE (provider, provider_event_id)
 * makes a redelivery a no-op. Processing happens in the worker.
 */
export async function ingestWebhook(
  pool: pg.Pool,
  provider: PaymentProvider,
  rawBody: Buffer,
  headers: Record<string, string>,
): Promise<WebhookAck> {
  const event = provider.verifyWebhook(rawBody, headers); // throws 400 on a bad signature
  const { payload, occurredAt, ...rest } = event;
  const stored: StoredEvent = { ...rest, occurredAt: occurredAt.toISOString() };
  const { rows } = await pool.query<{ id: string }>(
    `WITH inserted AS (
       INSERT INTO payment_webhook_events
         (provider, provider_event_id, event_type, provider_event_type, payload, event)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
       ON CONFLICT (provider, provider_event_id) DO NOTHING
       RETURNING id
     )
     SELECT id, pg_notify($7, id::text) FROM inserted`,
    [
      event.provider,
      event.providerEventId,
      event.type,
      event.providerEventType,
      JSON.stringify(payload ?? null),
      JSON.stringify(stored),
      PAYMENT_WEBHOOKS_CHANNEL,
    ],
  );
  return { received: true, duplicate: rows.length === 0 };
}

/** Retry delays for events that cannot be applied yet: 5 s, 10 s, 20 s … capped at 10 min. */
const backoffSeconds = (attempts: number) => Math.min(600, 5 * 2 ** Math.max(0, attempts - 1));
/** After this many attempts an unmatched event is closed with an error (and logged). */
const MAX_EVENT_ATTEMPTS = 10;

type Handled = { done: true; error?: string } | { done: false; error: string };

async function handleEvent(deps: PaymentDeps, event: StoredEvent): Promise<Handled> {
  if (event.type === 'ignored') return { done: true };
  if (event.type.startsWith('refund.')) {
    const matched = await recordRefundEvent(deps.pool, event);
    return matched ? { done: true } : { done: false, error: 'Refund not found yet' };
  }
  if (!event.paymentStatus) return { done: true, error: 'Payment event without a status' };
  const result = await recordPaymentStatus(deps, {
    provider: event.provider,
    paymentId: event.paymentId,
    providerPaymentId: event.providerPaymentId,
    status: event.paymentStatus,
    amountMinor: event.amountMinor,
    currency: event.currency,
    failure: event.failure,
    at: new Date(event.occurredAt),
  });
  // An event can overtake our own write of the provider id (tx2): try again shortly.
  return result.outcome === 'UNKNOWN_PAYMENT'
    ? { done: false, error: 'Payment not found yet' }
    : { done: true };
}

export interface InboxResult {
  processed: number;
  retried: number;
}

/**
 * Worker job (docs/07 §7.3): processes inbox rows oldest first. Rows are leased
 * (`locked_until`) with SKIP LOCKED, so several workers never take the same row, and a
 * crashed worker's lease simply runs out. Processing is idempotent, so at-least-once is safe.
 */
export async function processWebhookInbox(deps: PaymentDeps, batch = 20): Promise<InboxResult> {
  const { rows } = await deps.pool.query<{ id: string; event: StoredEvent; attempts: number }>(
    `UPDATE payment_webhook_events e
     SET locked_until = now() + interval '60 seconds', attempts = e.attempts + 1
     FROM (SELECT id FROM payment_webhook_events
           WHERE processed_at IS NULL AND next_attempt_at <= now()
             AND (locked_until IS NULL OR locked_until < now())
           ORDER BY received_at, id
           LIMIT $1
           FOR UPDATE SKIP LOCKED) due
     WHERE e.id = due.id
     RETURNING e.id, e.event, e.attempts`,
    [batch],
  );
  const result: InboxResult = { processed: 0, retried: 0 };
  // Oldest first, one at a time: events of one payment are applied in arrival order.
  rows.sort((a, b) => a.id.localeCompare(b.id));
  for (const row of rows) {
    let handled: Handled;
    try {
      handled = await handleEvent(deps, row.event);
    } catch (error) {
      deps.logger?.error({ err: error, eventId: row.id }, 'Webhook event processing failed');
      handled = { done: false, error: error instanceof Error ? error.message : String(error) };
    }
    const giveUp = !handled.done && row.attempts >= MAX_EVENT_ATTEMPTS;
    if (handled.done || giveUp) {
      if (giveUp)
        deps.logger?.error({ eventId: row.id, error: handled.error }, 'Webhook event abandoned');
      await deps.pool.query(
        `UPDATE payment_webhook_events
         SET processed_at = now(), processing_error = $2, locked_until = NULL WHERE id = $1`,
        [row.id, handled.error ?? null],
      );
      result.processed += 1;
    } else {
      await deps.pool.query(
        `UPDATE payment_webhook_events
         SET processing_error = $2, locked_until = NULL,
             next_attempt_at = now() + make_interval(secs => $3)
         WHERE id = $1`,
        [row.id, handled.error, backoffSeconds(row.attempts)],
      );
      result.retried += 1;
    }
  }
  return result;
}

/** Drains the inbox (tests and the worker's wake-up): runs batches until none is due. */
export async function drainWebhookInbox(deps: PaymentDeps): Promise<InboxResult> {
  const total: InboxResult = { processed: 0, retried: 0 };
  for (;;) {
    const batch = await processWebhookInbox(deps);
    total.processed += batch.processed;
    total.retried += batch.retried;
    if (batch.processed + batch.retried < 20) return total;
  }
}
