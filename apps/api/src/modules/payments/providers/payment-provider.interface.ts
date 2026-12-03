/**
 * Payment provider abstraction (docs/07 §7.1, ADR-009). The rest of the system never imports
 * a provider SDK: adapters map provider states into our `PaymentStatus` and provider events
 * into `ProviderEvent`.
 */
import type { ClientAction, PaymentStatus } from '@theatre-buddy/contracts';
import { DomainError } from '../../../platform/http/domain-error.js';

export type { ClientAction, PaymentStatus };

export type PaymentProviderName = 'STRIPE' | 'RAZORPAY' | 'FAKE';

/** Injection token for the configured PaymentProvider. */
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export interface CreatePaymentInput {
  /** Our `payments.id`; also sent to the provider as metadata. */
  paymentId: string;
  bookingId: string;
  /** Integer minor units (paise). */
  amountMinor: number;
  /** ISO 4217, upper case. */
  currency: string;
  /** Our idempotency key, passed to the provider so a retried create cannot charge twice. */
  idempotencyKey: string;
  customer: { email: string; phone?: string };
  /** Where the provider sends the browser back (redirect flows, 3-D Secure). */
  returnUrl: string;
  /** Payment deadline. Providers that cannot expire a payment are cancelled by the expiry job. */
  expiresAt: Date;
}

export interface CreatePaymentResult {
  providerPaymentId: string;
  clientAction: ClientAction;
  /** Status right after creation (normally CREATED). */
  status: PaymentStatus;
}

/** A payment as the provider sees it now (reconciliation, docs/07 §8.2). */
export interface ProviderPaymentStatus {
  providerPaymentId: string;
  status: PaymentStatus;
  amountMinor: number;
  currency: string;
  /** Minor units refunded so far. */
  amountRefundedMinor: number;
  /** Our ids, echoed from provider metadata when available. */
  bookingId: string | null;
  paymentId: string | null;
  failure: { code: string; message: string } | null;
}

export type RefundReason =
  'CUSTOMER_CANCEL' | 'SHOW_CANCELLED' | 'LATE_PAYMENT_NO_SEATS' | 'DUPLICATE_PAYMENT' | 'ADMIN';

export interface RefundInput {
  providerPaymentId: string;
  amountMinor: number;
  /** e.g. `refund-<paymentId>`; a retry with the same key returns the same refund. */
  idempotencyKey: string;
  reason: RefundReason;
}

export type RefundStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';

export interface RefundResult {
  providerRefundId: string;
  status: RefundStatus;
}

export const PROVIDER_EVENT_TYPES = [
  'payment.succeeded',
  'payment.failed',
  'payment.requires_action',
  'payment.processing',
  'payment.cancelled',
  'refund.pending',
  'refund.succeeded',
  'refund.failed',
  /** Verified, but not something we act on (acknowledge with 200 and drop). */
  'ignored',
] as const;
export type ProviderEventType = (typeof PROVIDER_EVENT_TYPES)[number];

/** A verified, provider-agnostic webhook event. */
export interface ProviderEvent {
  provider: PaymentProviderName;
  /** Unique per provider; `payment_webhook_events (provider, provider_event_id)` is UNIQUE. */
  providerEventId: string;
  type: ProviderEventType;
  /** The provider's own event name, e.g. `payment_intent.succeeded`. */
  providerEventType: string;
  providerPaymentId: string | null;
  providerRefundId: string | null;
  /** Payment status implied by the event, when it is a payment event. */
  paymentStatus: PaymentStatus | null;
  refundStatus: RefundStatus | null;
  amountMinor: number | null;
  currency: string | null;
  bookingId: string | null;
  paymentId: string | null;
  failure: { code: string; message: string } | null;
  occurredAt: Date;
  /** Parsed provider payload, stored in `payment_webhook_events.payload`. */
  payload: unknown;
}

export interface PaymentProvider {
  readonly name: PaymentProviderName;
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  getPayment(providerPaymentId: string): Promise<ProviderPaymentStatus>;
  /** Idempotent: cancelling an already-cancelled payment succeeds. Throws if it already succeeded. */
  cancelPayment(providerPaymentId: string): Promise<void>;
  refund(input: RefundInput): Promise<RefundResult>;
  /**
   * Verifies the signature over the **raw** request body and parses the event.
   * Throws `WebhookSignatureError` (400) on a missing, bad or stale signature.
   */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string>): ProviderEvent;
}

/** `502 PAYMENT_PROVIDER_ERROR`. `retryable` tells callers whether the same call may be retried. */
export class PaymentProviderError extends DomainError {
  readonly retryable: boolean;
  readonly providerCode: string | undefined;

  constructor(
    message: string,
    options: { retryable: boolean; providerCode?: string; cause?: unknown },
  ) {
    super('PAYMENT_PROVIDER_ERROR', {
      detail: message,
      meta: { retryable: options.retryable },
      cause: options.cause,
    });
    this.name = 'PaymentProviderError';
    this.retryable = options.retryable;
    this.providerCode = options.providerCode;
  }
}

/** `400 WEBHOOK_SIGNATURE_INVALID`. */
export class WebhookSignatureError extends DomainError {
  constructor(detail: string, cause?: unknown) {
    super('WEBHOOK_SIGNATURE_INVALID', { detail, cause });
    this.name = 'WebhookSignatureError';
  }
}

/** Case-insensitive header lookup (Node lower-cases incoming headers; tests may not). */
export function headerValue(headers: Record<string, string>, name: string): string | undefined {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return undefined;
}
