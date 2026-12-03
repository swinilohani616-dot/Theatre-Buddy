import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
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
  type RefundResult,
  type RefundStatus,
} from './payment-provider.interface.js';

/**
 * What happens when the customer submits a FAKE payment (`complete()`):
 * - SUCCEED: SUCCEEDED, `payment.succeeded`.
 * - DECLINE: FAILED (card_declined), `payment.failed`. The same payment can be completed again.
 * - REQUIRE_ACTION: REQUIRES_ACTION and a REDIRECT client action; `completeAction()` decides.
 * - DELAY: PROCESSING, `payment.processing`; `settle()` (or `delayMs`) decides later.
 */
export type FakeOutcome = 'SUCCEED' | 'DECLINE' | 'REQUIRE_ACTION' | 'DELAY';

export interface FakeWebhookDelivery {
  eventId: string;
  type: ProviderEventType;
  rawBody: Buffer;
  headers: Record<string, string>;
}

export interface FakePaymentProviderOptions {
  webhookSecret: string;
  defaultOutcome?: FakeOutcome;
  /** Refunds succeed immediately by default; PENDING waits for `settleRefund()`. */
  refundOutcome?: 'SUCCEED' | 'PENDING';
  /** With DELAY, settle as SUCCEED after this many ms (otherwise only `settle()` does). */
  delayMs?: number;
  /** Signature timestamps older than this are rejected (replay protection). Default 300 s. */
  toleranceSeconds?: number;
  now?: () => Date;
  /** Called for every emitted (or re-delivered) webhook, e.g. to post it to our endpoint. */
  onDelivery?: (delivery: FakeWebhookDelivery) => void;
}

export const FAKE_SIGNATURE_HEADER = 'fake-signature';
export const FAKE_PUBLIC_KEY = 'pk_fake_theatre_buddy';

interface FakePayment {
  providerPaymentId: string;
  input: CreatePaymentInput;
  outcome: FakeOutcome;
  status: PaymentStatus;
  amountRefundedMinor: number;
  failure: { code: string; message: string } | null;
}

interface FakeRefund {
  providerRefundId: string;
  input: RefundInput;
  status: RefundStatus;
}

const eventSchema = z.object({
  id: z.string().min(1),
  type: z.enum([
    'payment.succeeded',
    'payment.failed',
    'payment.requires_action',
    'payment.processing',
    'payment.cancelled',
    'refund.pending',
    'refund.succeeded',
    'refund.failed',
  ]),
  created: z.number().int(),
  data: z.object({
    providerPaymentId: z.string(),
    providerRefundId: z.string().nullable(),
    paymentId: z.string(),
    bookingId: z.string(),
    status: z.string(),
    refundStatus: z.enum(['PENDING', 'SUCCEEDED', 'FAILED']).nullable(),
    amountMinor: z.number().int(),
    currency: z.string(),
    failure: z.object({ code: z.string(), message: z.string() }).nullable(),
  }),
});
type FakeEventBody = z.infer<typeof eventSchema>;

/** Runs `fn` and turns its result or synchronous throw into a promise. */
function settled<T>(fn: () => T): Promise<T> {
  try {
    return Promise.resolve(fn());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

const PAYMENT_STATUS_SET = new Set<string>([
  'CREATED',
  'REQUIRES_ACTION',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
]);

/**
 * Deterministic in-memory payment provider for development and automated tests
 * (docs/07 §7.1). Webhooks are signed with HMAC-SHA256 in a Stripe-like header
 * (`t=<unix>,v1=<hex>` over `"<t>.<raw body>"`), so signature verification is exercised.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'FAKE' as const;

  private readonly payments = new Map<string, FakePayment>();
  private readonly refunds = new Map<string, FakeRefund>();
  private readonly paymentByIdempotencyKey = new Map<string, string>();
  private readonly refundByIdempotencyKey = new Map<string, string>();
  private readonly outcomeOverrides = new Map<string, FakeOutcome>();
  private readonly emitted: FakeWebhookDelivery[] = [];
  private eventCounter = 0;
  private refundCounter = 0;
  private unavailable = false;
  private readonly now: () => Date;
  private readonly toleranceSeconds: number;

  constructor(private readonly options: FakePaymentProviderOptions) {
    if (options.webhookSecret.length < 16) {
      throw new Error('The FAKE provider webhook secret must be at least 16 characters');
    }
    this.now = options.now ?? (() => new Date());
    this.toleranceSeconds = options.toleranceSeconds ?? 300;
  }

  // --- Test controls ---

  /** Outcome for a payment, keyed by our paymentId or bookingId (checked in that order). */
  setOutcome(paymentOrBookingId: string, outcome: FakeOutcome): void {
    this.outcomeOverrides.set(paymentOrBookingId, outcome);
  }

  /** Simulates a provider outage: every API call throws a retryable PAYMENT_PROVIDER_ERROR. */
  setUnavailable(unavailable: boolean): void {
    this.unavailable = unavailable;
  }

  /**
   * The customer submits the payment. Returns the resulting status. `outcome` overrides the
   * outcome chosen at creation (the development payment page's "decline" button).
   */
  complete(providerPaymentId: string, outcome?: FakeOutcome): PaymentStatus {
    const payment = this.mustFind(providerPaymentId);
    if (payment.status !== 'CREATED' && payment.status !== 'FAILED') {
      throw new Error(`Cannot complete a ${payment.status} fake payment`);
    }
    if (outcome) payment.outcome = outcome;
    switch (payment.outcome) {
      case 'SUCCEED':
        this.moveTo(payment, 'SUCCEEDED');
        break;
      case 'DECLINE':
        payment.failure = { code: 'card_declined', message: 'Your card was declined.' };
        this.moveTo(payment, 'FAILED');
        break;
      case 'REQUIRE_ACTION':
        this.moveTo(payment, 'REQUIRES_ACTION');
        break;
      case 'DELAY':
        this.moveTo(payment, 'PROCESSING');
        if (this.options.delayMs !== undefined) {
          const timer = setTimeout(() => {
            if (payment.status === 'PROCESSING') this.settle(providerPaymentId, 'SUCCEED');
          }, this.options.delayMs);
          timer.unref();
        }
        break;
    }
    return payment.status;
  }

  /** Finishes a REQUIRES_ACTION payment (3-D Secure passed or failed). */
  completeAction(providerPaymentId: string, passed: boolean): PaymentStatus {
    const payment = this.mustFind(providerPaymentId);
    if (payment.status !== 'REQUIRES_ACTION') {
      throw new Error(`Payment ${providerPaymentId} is not awaiting customer action`);
    }
    if (!passed) {
      payment.failure = {
        code: 'authentication_failed',
        message: 'The bank could not confirm this payment.',
      };
    }
    this.moveTo(payment, passed ? 'SUCCEEDED' : 'FAILED');
    return payment.status;
  }

  /** Settles a PROCESSING (DELAY) payment. */
  settle(providerPaymentId: string, result: 'SUCCEED' | 'DECLINE'): PaymentStatus {
    const payment = this.mustFind(providerPaymentId);
    if (payment.status !== 'PROCESSING') {
      throw new Error(`Payment ${providerPaymentId} is not processing`);
    }
    if (result === 'DECLINE') {
      payment.failure = { code: 'card_declined', message: 'Your card was declined.' };
    }
    this.moveTo(payment, result === 'SUCCEED' ? 'SUCCEEDED' : 'FAILED');
    return payment.status;
  }

  /** Settles a PENDING refund. */
  settleRefund(providerRefundId: string, result: 'SUCCEED' | 'FAIL'): RefundStatus {
    const refund = this.refunds.get(providerRefundId);
    if (!refund || refund.status !== 'PENDING') {
      throw new Error(`Refund ${providerRefundId} is not pending`);
    }
    const payment = this.mustFind(refund.input.providerPaymentId);
    if (result === 'SUCCEED') {
      refund.status = 'SUCCEEDED';
      this.applyRefund(payment, refund.input.amountMinor);
      this.emit('refund.succeeded', payment, refund);
    } else {
      refund.status = 'FAILED';
      this.emit('refund.failed', payment, refund);
    }
    return refund.status;
  }

  /** Every webhook emitted so far, in emission order. */
  deliveries(): readonly FakeWebhookDelivery[] {
    return [...this.emitted];
  }

  /** Returns and clears the emitted webhooks. */
  takeDeliveries(): FakeWebhookDelivery[] {
    return this.emitted.splice(0, this.emitted.length);
  }

  /**
   * A provider retry of the same event: same event id and body, freshly signed at the current
   * time (as real providers do). Also passed to `onDelivery`.
   */
  redeliver(delivery: FakeWebhookDelivery): FakeWebhookDelivery {
    const copy: FakeWebhookDelivery = {
      ...delivery,
      headers: { [FAKE_SIGNATURE_HEADER]: this.sign(delivery.rawBody) },
    };
    this.options.onDelivery?.(copy);
    return copy;
  }

  /** Deterministic shuffle (seeded), for out-of-order delivery tests. */
  static shuffle<T>(items: readonly T[], seed: number): T[] {
    const result = [...items];
    let state = seed >>> 0 || 1;
    const random = () => {
      // mulberry32
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j] as T, result[i] as T];
    }
    return result;
  }

  /** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`. Public so tests can forge stale or tampered headers. */
  sign(rawBody: Buffer, at: Date = this.now()): string {
    const timestamp = Math.floor(at.getTime() / 1000);
    const mac = createHmac('sha256', this.options.webhookSecret)
      .update(`${timestamp}.`)
      .update(rawBody)
      .digest('hex');
    return `t=${timestamp},v1=${mac}`;
  }

  // --- PaymentProvider ---

  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    return settled(() => this.createPaymentNow(input));
  }

  getPayment(providerPaymentId: string): Promise<ProviderPaymentStatus> {
    return settled(() => this.getPaymentNow(providerPaymentId));
  }

  cancelPayment(providerPaymentId: string): Promise<void> {
    return settled(() => this.cancelPaymentNow(providerPaymentId));
  }

  refund(input: RefundInput): Promise<RefundResult> {
    return settled(() => this.refundNow(input));
  }

  // --- synchronous implementations ---

  private createPaymentNow(input: CreatePaymentInput): CreatePaymentResult {
    this.assertAvailable();
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new PaymentProviderError('The amount must be a positive integer', { retryable: false });
    }
    const existingId = this.paymentByIdempotencyKey.get(input.idempotencyKey);
    if (existingId) {
      const existing = this.mustFind(existingId);
      if (
        existing.input.amountMinor !== input.amountMinor ||
        existing.input.currency !== input.currency ||
        existing.input.bookingId !== input.bookingId ||
        existing.input.paymentId !== input.paymentId
      ) {
        throw new PaymentProviderError('Idempotency key reused with different parameters', {
          retryable: false,
          providerCode: 'idempotency_key_in_use',
        });
      }
      return this.createResult(existing);
    }

    const providerPaymentId = `fake_pi_${createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 24)}`;
    const payment: FakePayment = {
      providerPaymentId,
      input: { ...input, customer: { ...input.customer } },
      outcome:
        this.outcomeOverrides.get(input.paymentId) ??
        this.outcomeOverrides.get(input.bookingId) ??
        this.options.defaultOutcome ??
        'SUCCEED',
      status: 'CREATED',
      amountRefundedMinor: 0,
      failure: null,
    };
    this.payments.set(providerPaymentId, payment);
    this.paymentByIdempotencyKey.set(input.idempotencyKey, providerPaymentId);
    return this.createResult(payment);
  }

  private getPaymentNow(providerPaymentId: string): ProviderPaymentStatus {
    this.assertAvailable();
    const payment = this.payments.get(providerPaymentId);
    if (!payment) {
      throw new PaymentProviderError(`No such payment: ${providerPaymentId}`, {
        retryable: false,
        providerCode: 'resource_missing',
      });
    }
    return {
      providerPaymentId,
      status: payment.status,
      amountMinor: payment.input.amountMinor,
      currency: payment.input.currency,
      amountRefundedMinor: payment.amountRefundedMinor,
      bookingId: payment.input.bookingId,
      paymentId: payment.input.paymentId,
      failure: payment.failure,
    };
  }

  private cancelPaymentNow(providerPaymentId: string): void {
    this.assertAvailable();
    const payment = this.payments.get(providerPaymentId);
    if (!payment) {
      throw new PaymentProviderError(`No such payment: ${providerPaymentId}`, { retryable: false });
    }
    if (payment.status === 'CANCELLED') return;
    if (
      payment.status === 'SUCCEEDED' ||
      payment.status === 'PROCESSING' ||
      payment.status === 'REFUNDED' ||
      payment.status === 'PARTIALLY_REFUNDED'
    ) {
      throw new PaymentProviderError(`Cannot cancel a ${payment.status} payment`, {
        retryable: false,
        providerCode: 'payment_intent_unexpected_state',
      });
    }
    this.moveTo(payment, 'CANCELLED');
  }

  private refundNow(input: RefundInput): RefundResult {
    this.assertAvailable();
    const existingId = this.refundByIdempotencyKey.get(input.idempotencyKey);
    if (existingId) {
      const existing = this.refunds.get(existingId)!;
      if (
        existing.input.providerPaymentId !== input.providerPaymentId ||
        existing.input.amountMinor !== input.amountMinor
      ) {
        throw new PaymentProviderError('Idempotency key reused with different parameters', {
          retryable: false,
          providerCode: 'idempotency_key_in_use',
        });
      }
      return { providerRefundId: existing.providerRefundId, status: existing.status };
    }
    const payment = this.payments.get(input.providerPaymentId);
    if (!payment) {
      throw new PaymentProviderError(`No such payment: ${input.providerPaymentId}`, {
        retryable: false,
      });
    }
    if (payment.status !== 'SUCCEEDED' && payment.status !== 'PARTIALLY_REFUNDED') {
      throw new PaymentProviderError(`Cannot refund a ${payment.status} payment`, {
        retryable: false,
      });
    }
    const pendingMinor = [...this.refunds.values()]
      .filter(
        (r) => r.input.providerPaymentId === payment.providerPaymentId && r.status === 'PENDING',
      )
      .reduce((sum, r) => sum + r.input.amountMinor, 0);
    const refundable = payment.input.amountMinor - payment.amountRefundedMinor - pendingMinor;
    if (
      !Number.isSafeInteger(input.amountMinor) ||
      input.amountMinor <= 0 ||
      input.amountMinor > refundable
    ) {
      throw new PaymentProviderError(`Refund amount must be between 1 and ${refundable}`, {
        retryable: false,
        providerCode: 'amount_too_large',
      });
    }
    this.refundCounter += 1;
    const refund: FakeRefund = {
      providerRefundId: `fake_re_${String(this.refundCounter).padStart(6, '0')}`,
      input: { ...input },
      status: 'PENDING',
    };
    this.refunds.set(refund.providerRefundId, refund);
    this.refundByIdempotencyKey.set(input.idempotencyKey, refund.providerRefundId);
    if ((this.options.refundOutcome ?? 'SUCCEED') === 'SUCCEED') {
      refund.status = 'SUCCEEDED';
      this.applyRefund(payment, input.amountMinor);
      this.emit('refund.succeeded', payment, refund);
    } else {
      this.emit('refund.pending', payment, refund);
    }
    return { providerRefundId: refund.providerRefundId, status: refund.status };
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string>): ProviderEvent {
    const header = headerValue(headers, FAKE_SIGNATURE_HEADER);
    if (!header) throw new WebhookSignatureError('Missing fake-signature header');
    const parts = new Map(
      header.split(',').map((part) => {
        const index = part.indexOf('=');
        return [part.slice(0, index).trim(), part.slice(index + 1).trim()] as const;
      }),
    );
    const timestamp = Number(parts.get('t'));
    const signature = parts.get('v1') ?? '';
    if (!Number.isInteger(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) {
      throw new WebhookSignatureError('Malformed fake-signature header');
    }
    const expected = createHmac('sha256', this.options.webhookSecret)
      .update(`${timestamp}.`)
      .update(rawBody)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
      throw new WebhookSignatureError('The webhook signature does not match');
    }
    const age = Math.floor(this.now().getTime() / 1000) - timestamp;
    if (Math.abs(age) > this.toleranceSeconds) {
      throw new WebhookSignatureError('The webhook timestamp is outside the tolerance');
    }

    let body: FakeEventBody;
    try {
      body = eventSchema.parse(JSON.parse(rawBody.toString('utf8')));
    } catch (error) {
      throw new WebhookSignatureError('The webhook payload is malformed', error);
    }
    const data = body.data;
    const isPayment = body.type.startsWith('payment.');
    return {
      provider: 'FAKE',
      providerEventId: body.id,
      type: body.type,
      providerEventType: body.type,
      providerPaymentId: data.providerPaymentId,
      providerRefundId: data.providerRefundId,
      paymentStatus:
        isPayment && PAYMENT_STATUS_SET.has(data.status) ? (data.status as PaymentStatus) : null,
      refundStatus: data.refundStatus,
      amountMinor: data.amountMinor,
      currency: data.currency,
      bookingId: data.bookingId,
      paymentId: data.paymentId,
      failure: data.failure,
      occurredAt: new Date(body.created * 1000),
      payload: body,
    };
  }

  // --- internals ---

  private createResult(payment: FakePayment): CreatePaymentResult {
    const id = payment.providerPaymentId;
    if (payment.outcome === 'REQUIRE_ACTION') {
      const url = new URL(payment.input.returnUrl);
      url.searchParams.set('fakePaymentId', id);
      return {
        providerPaymentId: id,
        status: payment.status,
        clientAction: {
          type: 'REDIRECT',
          providerOrderId: id,
          publicKey: null,
          clientSecret: null,
          redirectUrl: url.toString(),
        },
      };
    }
    return {
      providerPaymentId: id,
      status: payment.status,
      clientAction: {
        type: 'SDK_CHECKOUT',
        providerOrderId: id,
        publicKey: FAKE_PUBLIC_KEY,
        clientSecret: `${id}_secret`,
        redirectUrl: null,
      },
    };
  }

  private assertAvailable(): void {
    if (this.unavailable) {
      throw new PaymentProviderError('The fake provider is unavailable', {
        retryable: true,
        providerCode: 'unavailable',
      });
    }
  }

  private mustFind(providerPaymentId: string): FakePayment {
    const payment = this.payments.get(providerPaymentId);
    if (!payment) throw new Error(`Unknown fake payment ${providerPaymentId}`);
    return payment;
  }

  private applyRefund(payment: FakePayment, amountMinor: number): void {
    payment.amountRefundedMinor += amountMinor;
    payment.status =
      payment.amountRefundedMinor >= payment.input.amountMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  }

  private moveTo(payment: FakePayment, status: PaymentStatus): void {
    payment.status = status;
    if (status === 'SUCCEEDED') payment.failure = null;
    const type: ProviderEventType | undefined = (
      {
        SUCCEEDED: 'payment.succeeded',
        FAILED: 'payment.failed',
        REQUIRES_ACTION: 'payment.requires_action',
        PROCESSING: 'payment.processing',
        CANCELLED: 'payment.cancelled',
      } as Partial<Record<PaymentStatus, ProviderEventType>>
    )[status];
    if (type) this.emit(type, payment, null);
  }

  private emit(type: ProviderEventType, payment: FakePayment, refund: FakeRefund | null): void {
    this.eventCounter += 1;
    const body: FakeEventBody = {
      id: `evt_fake_${String(this.eventCounter).padStart(6, '0')}`,
      type: type as FakeEventBody['type'],
      created: Math.floor(this.now().getTime() / 1000),
      data: {
        providerPaymentId: payment.providerPaymentId,
        providerRefundId: refund?.providerRefundId ?? null,
        paymentId: payment.input.paymentId,
        bookingId: payment.input.bookingId,
        status: payment.status,
        refundStatus: refund?.status ?? null,
        amountMinor: refund ? refund.input.amountMinor : payment.input.amountMinor,
        currency: payment.input.currency,
        failure: payment.failure,
      },
    };
    const rawBody = Buffer.from(JSON.stringify(body));
    const delivery: FakeWebhookDelivery = {
      eventId: body.id,
      type,
      rawBody,
      headers: { [FAKE_SIGNATURE_HEADER]: this.sign(rawBody) },
    };
    this.emitted.push(delivery);
    this.options.onDelivery?.(delivery);
  }
}
