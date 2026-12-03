import Stripe from 'stripe';
import {
  headerValue,
  PaymentProviderError,
  WebhookSignatureError,
  type CreatePaymentInput,
  type CreatePaymentResult,
  type PaymentProvider,
  type PaymentStatus,
  type ProviderEvent,
  type ProviderEventType,
  type ProviderPaymentStatus,
  type RefundInput,
  type RefundReason,
  type RefundResult,
  type RefundStatus,
} from './payment-provider.interface.js';

export interface StripePaymentProviderOptions {
  secretKey: string;
  publishableKey: string;
  webhookSecret: string;
  /** Injected in tests to mock the HTTP layer (e.g. `Stripe.createFetchHttpClient(fakeFetch)`). */
  httpClient?: Stripe.HttpClient;
  /** Automatic network retries with Stripe's own idempotency handling. Default 2. */
  maxNetworkRetries?: number;
  /** Request timeout in ms. Default 20 s. */
  timeoutMs?: number;
  /** Webhook timestamp tolerance (replay protection). Default 300 s, Stripe's default. */
  webhookToleranceSeconds?: number;
}

/**
 * Maps a PaymentIntent to our payment status (docs/03 `payments.status`).
 * `requires_payment_method` is the initial state, and also the state after a declined
 * attempt: `last_payment_error` tells them apart. Refunds are read from the latest charge.
 */
export function mapStripePaymentIntentStatus(intent: {
  status: Stripe.PaymentIntent.Status;
  last_payment_error?: unknown;
  latest_charge?: string | Pick<Stripe.Charge, 'amount_refunded' | 'refunded'> | null;
}): PaymentStatus {
  switch (intent.status) {
    case 'requires_payment_method':
      return intent.last_payment_error ? 'FAILED' : 'CREATED';
    case 'requires_confirmation':
      return 'CREATED';
    case 'requires_action':
      return 'REQUIRES_ACTION';
    case 'processing':
    case 'requires_capture':
      // We use automatic capture; an uncaptured intent is money in flight.
      return 'PROCESSING';
    case 'canceled':
      return 'CANCELLED';
    case 'succeeded': {
      const charge = intent.latest_charge;
      if (charge && typeof charge === 'object' && charge.amount_refunded > 0) {
        return charge.refunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      }
      return 'SUCCEEDED';
    }
    default:
      // Unknown future status: treat as in-flight so reconciliation keeps polling.
      return 'PROCESSING';
  }
}

export function mapStripeRefundStatus(status: string | null | undefined): RefundStatus {
  switch (status) {
    case 'succeeded':
      return 'SUCCEEDED';
    case 'failed':
    case 'canceled':
      return 'FAILED';
    default:
      // pending, requires_action, or unknown
      return 'PENDING';
  }
}

const STRIPE_REFUND_REASON: Partial<Record<RefundReason, Stripe.RefundCreateParams.Reason>> = {
  CUSTOMER_CANCEL: 'requested_by_customer',
  DUPLICATE_PAYMENT: 'duplicate',
};

const PAYMENT_EVENT_TYPES: Record<string, ProviderEventType> = {
  'payment_intent.succeeded': 'payment.succeeded',
  'payment_intent.payment_failed': 'payment.failed',
  'payment_intent.requires_action': 'payment.requires_action',
  'payment_intent.processing': 'payment.processing',
  'payment_intent.canceled': 'payment.cancelled',
};

const REFUND_EVENT_TYPES = new Set(['refund.created', 'refund.updated', 'refund.failed']);

function metadataValue(metadata: Stripe.Metadata | null | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Stripe in test mode (ADR-015). Only this file imports the Stripe SDK. */
export class StripePaymentProvider implements PaymentProvider {
  readonly name = 'STRIPE' as const;
  private readonly stripe: Stripe;
  private readonly webhookTolerance: number;

  constructor(private readonly options: StripePaymentProviderOptions) {
    this.stripe = new Stripe(options.secretKey, {
      maxNetworkRetries: options.maxNetworkRetries ?? 2,
      timeout: options.timeoutMs ?? 20_000,
      telemetry: false,
      appInfo: { name: 'theatre-buddy' },
      ...(options.httpClient ? { httpClient: options.httpClient } : {}),
    });
    this.webhookTolerance = options.webhookToleranceSeconds ?? 300;
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const intent = await this.call(() =>
      this.stripe.paymentIntents.create(
        {
          amount: input.amountMinor,
          currency: input.currency.toLowerCase(),
          automatic_payment_methods: { enabled: true },
          description: `Theatre Buddy booking ${input.bookingId}`,
          receipt_email: input.customer.email,
          metadata: { bookingId: input.bookingId, paymentId: input.paymentId },
        },
        { idempotencyKey: input.idempotencyKey },
      ),
    );
    return {
      providerPaymentId: intent.id,
      status: mapStripePaymentIntentStatus(intent),
      clientAction: {
        type: 'SDK_CHECKOUT',
        providerOrderId: intent.id,
        publicKey: this.options.publishableKey,
        clientSecret: intent.client_secret,
        redirectUrl: null,
      },
    };
  }

  async getPayment(providerPaymentId: string): Promise<ProviderPaymentStatus> {
    const intent = await this.call(() =>
      this.stripe.paymentIntents.retrieve(providerPaymentId, { expand: ['latest_charge'] }),
    );
    const charge = typeof intent.latest_charge === 'object' ? intent.latest_charge : null;
    const error = intent.last_payment_error;
    return {
      providerPaymentId: intent.id,
      status: mapStripePaymentIntentStatus(intent),
      amountMinor: intent.amount,
      currency: intent.currency.toUpperCase(),
      amountRefundedMinor: charge?.amount_refunded ?? 0,
      bookingId: metadataValue(intent.metadata, 'bookingId'),
      paymentId: metadataValue(intent.metadata, 'paymentId'),
      failure: error
        ? {
            code: error.decline_code ?? error.code ?? 'payment_failed',
            message: error.message ?? 'The payment failed.',
          }
        : null,
    };
  }

  async cancelPayment(providerPaymentId: string): Promise<void> {
    try {
      await this.stripe.paymentIntents.cancel(providerPaymentId);
    } catch (error) {
      // Already cancelled is success (idempotent). Anything else in an unexpected state
      // (e.g. succeeded) must reach the caller: money may have moved.
      if (
        error instanceof Stripe.errors.StripeInvalidRequestError &&
        error.code === 'payment_intent_unexpected_state'
      ) {
        const current = await this.call(() =>
          this.stripe.paymentIntents.retrieve(providerPaymentId),
        );
        if (current.status === 'canceled') return;
      }
      throw this.wrap(error);
    }
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    const reason = STRIPE_REFUND_REASON[input.reason];
    const refund = await this.call(() =>
      this.stripe.refunds.create(
        {
          payment_intent: input.providerPaymentId,
          amount: input.amountMinor,
          ...(reason ? { reason } : {}),
          metadata: { reason: input.reason },
        },
        { idempotencyKey: input.idempotencyKey },
      ),
    );
    return { providerRefundId: refund.id, status: mapStripeRefundStatus(refund.status) };
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string>): ProviderEvent {
    const signature = headerValue(headers, 'stripe-signature');
    if (!signature) throw new WebhookSignatureError('Missing Stripe-Signature header');
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        this.options.webhookSecret,
        this.webhookTolerance,
      );
    } catch (error) {
      throw new WebhookSignatureError(
        error instanceof Error ? error.message : 'The Stripe signature is not valid',
        error,
      );
    }
    return toProviderEvent(event);
  }

  private async call<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request();
    } catch (error) {
      throw this.wrap(error);
    }
  }

  private wrap(error: unknown): PaymentProviderError {
    if (error instanceof PaymentProviderError) return error;
    if (error instanceof Stripe.errors.StripeError) {
      const retryable =
        error instanceof Stripe.errors.StripeConnectionError ||
        error instanceof Stripe.errors.StripeAPIError ||
        error instanceof Stripe.errors.StripeRateLimitError ||
        (error.statusCode !== undefined && error.statusCode >= 500);
      return new PaymentProviderError(`Stripe: ${error.message}`, {
        retryable,
        providerCode: error.code ?? error.type,
        cause: error,
      });
    }
    return new PaymentProviderError('Unexpected error calling Stripe', {
      retryable: true,
      cause: error,
    });
  }
}

/** Maps a verified Stripe event to our provider-agnostic event. */
export function toProviderEvent(event: Stripe.Event): ProviderEvent {
  const base = {
    provider: 'STRIPE' as const,
    providerEventId: event.id,
    providerEventType: event.type,
    occurredAt: new Date(event.created * 1000),
    payload: event,
  };
  const paymentType = PAYMENT_EVENT_TYPES[event.type];
  if (paymentType) {
    const intent = event.data.object as Stripe.PaymentIntent;
    const error = intent.last_payment_error;
    return {
      ...base,
      type: paymentType,
      providerPaymentId: intent.id,
      providerRefundId: null,
      paymentStatus: mapStripePaymentIntentStatus(intent),
      refundStatus: null,
      amountMinor: intent.amount,
      currency: intent.currency.toUpperCase(),
      bookingId: metadataValue(intent.metadata, 'bookingId'),
      paymentId: metadataValue(intent.metadata, 'paymentId'),
      failure: error
        ? {
            code: error.decline_code ?? error.code ?? 'payment_failed',
            message: error.message ?? 'The payment failed.',
          }
        : null,
    };
  }
  if (REFUND_EVENT_TYPES.has(event.type)) {
    const refund = event.data.object as Stripe.Refund;
    const refundStatus = mapStripeRefundStatus(refund.status);
    const intentId =
      typeof refund.payment_intent === 'string'
        ? refund.payment_intent
        : (refund.payment_intent?.id ?? null);
    return {
      ...base,
      type:
        refundStatus === 'SUCCEEDED'
          ? 'refund.succeeded'
          : refundStatus === 'FAILED'
            ? 'refund.failed'
            : 'refund.pending',
      providerPaymentId: intentId,
      providerRefundId: refund.id,
      paymentStatus: null,
      refundStatus,
      amountMinor: refund.amount,
      currency: refund.currency.toUpperCase(),
      bookingId: null,
      paymentId: null,
      failure: refund.failure_reason
        ? { code: refund.failure_reason, message: 'The refund failed.' }
        : null,
    };
  }
  return {
    ...base,
    type: 'ignored',
    providerPaymentId: null,
    providerRefundId: null,
    paymentStatus: null,
    refundStatus: null,
    amountMinor: null,
    currency: null,
    bookingId: null,
    paymentId: null,
    failure: null,
  };
}
