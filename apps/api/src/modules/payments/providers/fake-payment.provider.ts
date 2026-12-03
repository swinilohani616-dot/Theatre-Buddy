import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  InMemoryFakeProviderStore,
  type FakeOutcome,
  type FakePaymentState,
  type FakeProviderStore,
  type FakeRefundState,
  type FakeStoreTx,
} from './fake-provider-store.js';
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
export type { FakeOutcome };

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
  /**
   * Where payments and refunds are kept. Defaults to process memory (unit tests); the app
   * passes the PostgreSQL store so the API and the worker share one simulated provider.
   */
  store?: FakeProviderStore;
}

export const FAKE_SIGNATURE_HEADER = 'fake-signature';
export const FAKE_PUBLIC_KEY = 'pk_fake_theatre_buddy';

type FakePayment = FakePaymentState;
type FakeRefund = FakeRefundState;

/** A webhook decided inside a store transaction, sent once the transaction has committed. */
interface PendingEmit {
  eventNumber: number;
  type: ProviderEventType;
  payment: FakePayment;
  refund: FakeRefund | null;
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

const EVENT_FOR_STATUS: Partial<Record<PaymentStatus, ProviderEventType>> = {
  SUCCEEDED: 'payment.succeeded',
  FAILED: 'payment.failed',
  REQUIRES_ACTION: 'payment.requires_action',
  PROCESSING: 'payment.processing',
  CANCELLED: 'payment.cancelled',
};

/**
 * Deterministic payment provider for development and automated tests (docs/07 §7.1).
 * Webhooks are signed with HMAC-SHA256 in a Stripe-like header (`t=<unix>,v1=<hex>` over
 * `"<t>.<raw body>"`), so signature verification is exercised.
 *
 * State lives in a `FakeProviderStore`: in memory by default, in PostgreSQL in the app, so a
 * payment created by the API can be reconciled and refunded by the worker (Phase 8B). Every
 * operation is one store transaction; the webhooks it decides are sent after it commits.
 * Test controls that are not provider state (forced outcomes, outages, the list of emitted
 * webhooks) stay per process.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'FAKE' as const;

  private readonly store: FakeProviderStore;
  private readonly outcomeOverrides = new Map<string, FakeOutcome>();
  private readonly emitted: FakeWebhookDelivery[] = [];
  private unavailable = false;
  private readonly now: () => Date;
  private readonly toleranceSeconds: number;

  constructor(private readonly options: FakePaymentProviderOptions) {
    if (options.webhookSecret.length < 16) {
      throw new Error('The FAKE provider webhook secret must be at least 16 characters');
    }
    this.store = options.store ?? new InMemoryFakeProviderStore();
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
   * The customer submits the payment. Resolves to the resulting status. `outcome` overrides
   * the outcome chosen at creation (the development payment page's "decline" button).
   */
  complete(providerPaymentId: string, outcome?: FakeOutcome): Promise<PaymentStatus> {
    return this.change(providerPaymentId, async (payment, emit) => {
      if (payment.status !== 'CREATED' && payment.status !== 'FAILED') {
        throw new Error(`Cannot complete a ${payment.status} fake payment`);
      }
      if (outcome) payment.outcome = outcome;
      switch (payment.outcome) {
        case 'SUCCEED':
          await this.moveTo(payment, 'SUCCEEDED', emit);
          break;
        case 'DECLINE':
          payment.failure = { code: 'card_declined', message: 'Your card was declined.' };
          await this.moveTo(payment, 'FAILED', emit);
          break;
        case 'REQUIRE_ACTION':
          await this.moveTo(payment, 'REQUIRES_ACTION', emit);
          break;
        case 'DELAY':
          await this.moveTo(payment, 'PROCESSING', emit);
          if (this.options.delayMs !== undefined) {
            const timer = setTimeout(() => {
              this.settle(providerPaymentId, 'SUCCEED').catch(() => undefined);
            }, this.options.delayMs);
            timer.unref();
          }
          break;
      }
      return payment.status;
    });
  }

  /** Finishes a REQUIRES_ACTION payment (3-D Secure passed or failed). */
  completeAction(providerPaymentId: string, passed: boolean): Promise<PaymentStatus> {
    return this.change(providerPaymentId, async (payment, emit) => {
      if (payment.status !== 'REQUIRES_ACTION') {
        throw new Error(`Payment ${providerPaymentId} is not awaiting customer action`);
      }
      if (!passed) {
        payment.failure = {
          code: 'authentication_failed',
          message: 'The bank could not confirm this payment.',
        };
      }
      await this.moveTo(payment, passed ? 'SUCCEEDED' : 'FAILED', emit);
      return payment.status;
    });
  }

  /** Settles a PROCESSING (DELAY) payment. */
  settle(providerPaymentId: string, result: 'SUCCEED' | 'DECLINE'): Promise<PaymentStatus> {
    return this.change(providerPaymentId, async (payment, emit) => {
      if (payment.status !== 'PROCESSING') {
        throw new Error(`Payment ${providerPaymentId} is not processing`);
      }
      if (result === 'DECLINE') {
        payment.failure = { code: 'card_declined', message: 'Your card was declined.' };
      }
      await this.moveTo(payment, result === 'SUCCEED' ? 'SUCCEEDED' : 'FAILED', emit);
      return payment.status;
    });
  }

  /** Settles a PENDING refund. */
  async settleRefund(providerRefundId: string, result: 'SUCCEED' | 'FAIL'): Promise<RefundStatus> {
    const known = await this.store.transaction((tx) => tx.refund(providerRefundId));
    if (!known) throw new Error(`Refund ${providerRefundId} is not pending`);
    return this.change(known.input.providerPaymentId, async (payment, emit, tx) => {
      const refund = await tx.refund(providerRefundId);
      if (!refund || refund.status !== 'PENDING') {
        throw new Error(`Refund ${providerRefundId} is not pending`);
      }
      if (result === 'SUCCEED') {
        refund.status = 'SUCCEEDED';
        this.applyRefund(payment, refund.input.amountMinor);
        await emit('refund.succeeded', refund);
      } else {
        refund.status = 'FAILED';
        await emit('refund.failed', refund);
      }
      await tx.updateRefund(refund);
      return refund.status;
    });
  }

  /** Every webhook emitted by this process so far, in emission order. */
  deliveries(): readonly FakeWebhookDelivery[] {
    return [...this.emitted];
  }

  /** Returns and clears the webhooks emitted by this process. */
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

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    this.assertAvailable();
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new PaymentProviderError('The amount must be a positive integer', { retryable: false });
    }
    const payment = await this.store.transaction(async (tx) => {
      const candidate: FakePayment = {
        providerPaymentId: `fake_pi_${createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 24)}`,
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
      const stored =
        (await tx.paymentByIdempotencyKey(input.idempotencyKey)) ??
        (await tx.insertPayment(candidate));
      if (
        stored.input.amountMinor !== input.amountMinor ||
        stored.input.currency !== input.currency ||
        stored.input.bookingId !== input.bookingId ||
        stored.input.paymentId !== input.paymentId
      ) {
        throw new PaymentProviderError('Idempotency key reused with different parameters', {
          retryable: false,
          providerCode: 'idempotency_key_in_use',
        });
      }
      return stored;
    });
    return this.createResult(payment);
  }

  async getPayment(providerPaymentId: string): Promise<ProviderPaymentStatus> {
    this.assertAvailable();
    const payment = await this.store.transaction((tx) => tx.payment(providerPaymentId));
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

  async cancelPayment(providerPaymentId: string): Promise<void> {
    this.assertAvailable();
    await this.change(
      providerPaymentId,
      async (payment, emit) => {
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
        await this.moveTo(payment, 'CANCELLED', emit);
      },
      () => new PaymentProviderError(`No such payment: ${providerPaymentId}`, { retryable: false }),
    );
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    this.assertAvailable();
    // Lock order: the payment first (inside `change`), then its refunds.
    return this.change(
      input.providerPaymentId,
      async (payment, emit, tx) => {
        const existing = await tx.refundByIdempotencyKey(input.idempotencyKey);
        if (existing) {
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
        if (payment.status !== 'SUCCEEDED' && payment.status !== 'PARTIALLY_REFUNDED') {
          throw new PaymentProviderError(`Cannot refund a ${payment.status} payment`, {
            retryable: false,
          });
        }
        const pendingMinor = (await tx.refundsOfPayment(payment.providerPaymentId))
          .filter((r) => r.status === 'PENDING')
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
        const refund: FakeRefund = {
          providerRefundId: `fake_re_${String(await tx.next('refund')).padStart(6, '0')}`,
          input: { ...input },
          status: 'PENDING',
        };
        if ((this.options.refundOutcome ?? 'SUCCEED') === 'SUCCEED') {
          refund.status = 'SUCCEEDED';
          this.applyRefund(payment, input.amountMinor);
          await emit('refund.succeeded', refund);
        } else {
          await emit('refund.pending', refund);
        }
        await tx.insertRefund(refund);
        return { providerRefundId: refund.providerRefundId, status: refund.status };
      },
      () =>
        new PaymentProviderError(`No such payment: ${input.providerPaymentId}`, {
          retryable: false,
        }),
    );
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

  /**
   * One read-modify-write of a payment in a store transaction (the payment row is locked).
   * Webhooks decided by `work` are delivered after the transaction commits.
   */
  private async change<T>(
    providerPaymentId: string,
    work: (
      payment: FakePayment,
      emit: (type: ProviderEventType, refund?: FakeRefund | null) => Promise<void>,
      tx: FakeStoreTx,
    ) => Promise<T>,
    missing: () => Error = () => new Error(`Unknown fake payment ${providerPaymentId}`),
  ): Promise<T> {
    const pending: PendingEmit[] = [];
    const result = await this.store.transaction(async (tx) => {
      const payment = await tx.payment(providerPaymentId);
      if (!payment) throw missing();
      const emit = async (type: ProviderEventType, refund: FakeRefund | null = null) => {
        pending.push({
          eventNumber: await tx.next('event'),
          type,
          payment: structuredClone(payment),
          refund: refund && structuredClone(refund),
        });
      };
      const value = await work(payment, emit, tx);
      await tx.updatePayment(payment);
      return value;
    });
    for (const event of pending) this.deliver(event);
    return result;
  }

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

  private applyRefund(payment: FakePayment, amountMinor: number): void {
    payment.amountRefundedMinor += amountMinor;
    payment.status =
      payment.amountRefundedMinor >= payment.input.amountMinor ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
  }

  private async moveTo(
    payment: FakePayment,
    status: PaymentStatus,
    emit: (type: ProviderEventType) => Promise<void>,
  ): Promise<void> {
    payment.status = status;
    if (status === 'SUCCEEDED') payment.failure = null;
    const type = EVENT_FOR_STATUS[status];
    if (type) await emit(type);
  }

  private deliver({ eventNumber, type, payment, refund }: PendingEmit): void {
    const body: FakeEventBody = {
      id: `evt_fake_${String(eventNumber).padStart(6, '0')}`,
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
