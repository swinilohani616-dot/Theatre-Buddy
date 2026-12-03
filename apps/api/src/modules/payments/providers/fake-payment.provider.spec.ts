import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FAKE_SIGNATURE_HEADER,
  FakePaymentProvider,
  type FakePaymentProviderOptions,
  type FakeWebhookDelivery,
} from './fake-payment.provider.js';
import {
  PaymentProviderError,
  WebhookSignatureError,
  type CreatePaymentInput,
} from './payment-provider.interface.js';

const SECRET = 'fake-secret-for-unit-tests';
const T0 = new Date('2026-12-20T13:00:00Z');

function setup(options: Partial<FakePaymentProviderOptions> = {}) {
  let now = T0;
  const delivered: FakeWebhookDelivery[] = [];
  const provider = new FakePaymentProvider({
    webhookSecret: SECRET,
    now: () => now,
    onDelivery: (d) => delivered.push(d),
    ...options,
  });
  return {
    provider,
    delivered,
    advance: (seconds: number) => {
      now = new Date(now.getTime() + seconds * 1000);
    },
  };
}

function input(overrides: Partial<CreatePaymentInput> = {}): CreatePaymentInput {
  return {
    paymentId: 'payment-1',
    bookingId: 'booking-1',
    amountMinor: 190850,
    currency: 'INR',
    idempotencyKey: 'pay-payment-1',
    customer: { email: 'asha@example.com' },
    returnUrl: 'http://localhost:5173/checkout/pending?b=1',
    expiresAt: new Date('2026-12-20T13:07:00Z'),
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('FakePaymentProvider payments', () => {
  it('creates deterministically and idempotently', async () => {
    const { provider } = setup();
    const first = await provider.createPayment(input());
    const again = await provider.createPayment(input());
    expect(again).toEqual(first);
    expect(first.providerPaymentId).toMatch(/^fake_pi_[0-9a-f]{24}$/);
    expect(first.status).toBe('CREATED');
    expect(first.clientAction).toMatchObject({ type: 'SDK_CHECKOUT', redirectUrl: null });
    // Same key on a fresh provider gives the same id (deterministic).
    expect((await setup().provider.createPayment(input())).providerPaymentId).toBe(
      first.providerPaymentId,
    );
  });

  it('rejects an idempotency key reused with different parameters', async () => {
    const { provider } = setup();
    await provider.createPayment(input());
    await expect(provider.createPayment(input({ amountMinor: 1 }))).rejects.toMatchObject({
      code: 'PAYMENT_PROVIDER_ERROR',
      providerCode: 'idempotency_key_in_use',
      retryable: false,
    });
  });

  it('rejects non-positive amounts', async () => {
    await expect(setup().provider.createPayment(input({ amountMinor: 0 }))).rejects.toBeInstanceOf(
      PaymentProviderError,
    );
  });

  it('SUCCEED: completes with a signed payment.succeeded event', async () => {
    const { provider, delivered } = setup();
    const { providerPaymentId } = await provider.createPayment(input());
    expect(await provider.complete(providerPaymentId)).toBe('SUCCEEDED');
    expect((await provider.getPayment(providerPaymentId)).status).toBe('SUCCEEDED');

    expect(delivered).toHaveLength(1);
    const event = provider.verifyWebhook(delivered[0]!.rawBody, delivered[0]!.headers);
    expect(event).toMatchObject({
      provider: 'FAKE',
      type: 'payment.succeeded',
      providerEventId: 'evt_fake_000001',
      providerPaymentId,
      paymentStatus: 'SUCCEEDED',
      amountMinor: 190850,
      currency: 'INR',
      bookingId: 'booking-1',
      paymentId: 'payment-1',
      failure: null,
    });
    expect(event.occurredAt).toEqual(T0);
  });

  it('DECLINE: fails, and the same payment can be retried after the customer fixes it', async () => {
    const { provider, delivered } = setup();
    provider.setOutcome('booking-1', 'DECLINE');
    const { providerPaymentId } = await provider.createPayment(input());
    expect(await provider.complete(providerPaymentId)).toBe('FAILED');
    const status = await provider.getPayment(providerPaymentId);
    expect(status.failure).toEqual({ code: 'card_declined', message: 'Your card was declined.' });
    expect(provider.verifyWebhook(delivered[0]!.rawBody, delivered[0]!.headers).type).toBe(
      'payment.failed',
    );
    // Still declining: completing again fails again.
    expect(await provider.complete(providerPaymentId)).toBe('FAILED');
  });

  it('REQUIRE_ACTION: redirects, then the action decides', async () => {
    const { provider, delivered } = setup({ defaultOutcome: 'REQUIRE_ACTION' });
    const created = await provider.createPayment(input());
    expect(created.clientAction.type).toBe('REDIRECT');
    const redirect = new URL(created.clientAction.redirectUrl!);
    expect(redirect.searchParams.get('b')).toBe('1');
    expect(redirect.searchParams.get('fakePaymentId')).toBe(created.providerPaymentId);

    expect(await provider.complete(created.providerPaymentId)).toBe('REQUIRES_ACTION');
    expect(await provider.completeAction(created.providerPaymentId, true)).toBe('SUCCEEDED');
    expect(delivered.map((d) => d.type)).toEqual(['payment.requires_action', 'payment.succeeded']);

    provider.setOutcome('payment-2', 'REQUIRE_ACTION');
    const second = await provider.createPayment(
      input({ paymentId: 'payment-2', idempotencyKey: 'k2' }),
    );
    await provider.complete(second.providerPaymentId);
    expect(await provider.completeAction(second.providerPaymentId, false)).toBe('FAILED');
    await expect(provider.completeAction(second.providerPaymentId, true)).rejects.toThrow(
      /not awaiting/,
    );
  });

  it('DELAY: processing until settled (explicitly or by timer)', async () => {
    const { provider, delivered } = setup({ defaultOutcome: 'DELAY' });
    const a = await provider.createPayment(input());
    expect(await provider.complete(a.providerPaymentId)).toBe('PROCESSING');
    expect(await provider.settle(a.providerPaymentId, 'DECLINE')).toBe('FAILED');
    expect(delivered.map((d) => d.type)).toEqual(['payment.processing', 'payment.failed']);

    vi.useFakeTimers();
    const timed = setup({ defaultOutcome: 'DELAY', delayMs: 5000 });
    const b = await timed.provider.createPayment(input());
    await timed.provider.complete(b.providerPaymentId);
    vi.advanceTimersByTime(4999);
    expect((await timed.provider.getPayment(b.providerPaymentId)).status).toBe('PROCESSING');
    vi.advanceTimersByTime(1);
    expect((await timed.provider.getPayment(b.providerPaymentId)).status).toBe('SUCCEEDED');
  });

  it('cancels idempotently but never a succeeded payment', async () => {
    const { provider, delivered } = setup();
    const a = await provider.createPayment(input());
    await provider.cancelPayment(a.providerPaymentId);
    await provider.cancelPayment(a.providerPaymentId);
    expect(delivered.map((d) => d.type)).toEqual(['payment.cancelled']);
    expect((await provider.getPayment(a.providerPaymentId)).status).toBe('CANCELLED');

    const b = await provider.createPayment(input({ idempotencyKey: 'k2', paymentId: 'p2' }));
    await provider.complete(b.providerPaymentId);
    await expect(provider.cancelPayment(b.providerPaymentId)).rejects.toMatchObject({
      retryable: false,
    });
  });

  it('simulates an outage with retryable errors', async () => {
    const { provider } = setup();
    provider.setUnavailable(true);
    await expect(provider.createPayment(input())).rejects.toMatchObject({
      code: 'PAYMENT_PROVIDER_ERROR',
      retryable: true,
    });
    await expect(provider.getPayment('x')).rejects.toBeInstanceOf(PaymentProviderError);
    provider.setUnavailable(false);
    await expect(provider.createPayment(input())).resolves.toBeDefined();
  });

  it('reports unknown payments', async () => {
    await expect(setup().provider.getPayment('fake_pi_nope')).rejects.toMatchObject({
      providerCode: 'resource_missing',
    });
  });
});

describe('FakePaymentProvider refunds', () => {
  async function paid(options: Partial<FakePaymentProviderOptions> = {}) {
    const ctx = setup(options);
    const { providerPaymentId } = await ctx.provider.createPayment(input());
    await ctx.provider.complete(providerPaymentId);
    return { ...ctx, providerPaymentId };
  }

  it('refunds partially then fully, idempotently by key', async () => {
    const { provider, providerPaymentId } = await paid();
    const first = await provider.refund({
      providerPaymentId,
      amountMinor: 50000,
      idempotencyKey: 'refund-1',
      reason: 'CUSTOMER_CANCEL',
    });
    expect(first).toEqual({ providerRefundId: 'fake_re_000001', status: 'SUCCEEDED' });
    expect(
      await provider.refund({
        providerPaymentId,
        amountMinor: 50000,
        idempotencyKey: 'refund-1',
        reason: 'CUSTOMER_CANCEL',
      }),
    ).toEqual(first);
    expect(await provider.getPayment(providerPaymentId)).toMatchObject({
      status: 'PARTIALLY_REFUNDED',
      amountRefundedMinor: 50000,
    });

    await expect(
      provider.refund({
        providerPaymentId,
        amountMinor: 140851,
        idempotencyKey: 'refund-2',
        reason: 'ADMIN',
      }),
    ).rejects.toMatchObject({ providerCode: 'amount_too_large' });
    await provider.refund({
      providerPaymentId,
      amountMinor: 140850,
      idempotencyKey: 'refund-3',
      reason: 'ADMIN',
    });
    expect((await provider.getPayment(providerPaymentId)).status).toBe('REFUNDED');
  });

  it('pending refunds settle later with an event', async () => {
    const { provider, providerPaymentId, delivered } = await paid({ refundOutcome: 'PENDING' });
    const refund = await provider.refund({
      providerPaymentId,
      amountMinor: 190850,
      idempotencyKey: 'refund-1',
      reason: 'LATE_PAYMENT_NO_SEATS',
    });
    expect(refund.status).toBe('PENDING');
    // The pending amount is reserved: nothing more can be refunded meanwhile.
    await expect(
      provider.refund({
        providerPaymentId,
        amountMinor: 1,
        idempotencyKey: 'refund-2',
        reason: 'ADMIN',
      }),
    ).rejects.toBeInstanceOf(PaymentProviderError);
    expect(await provider.settleRefund(refund.providerRefundId, 'SUCCEED')).toBe('SUCCEEDED');
    const types = delivered.map((d) => d.type);
    expect(types).toEqual(['payment.succeeded', 'refund.pending', 'refund.succeeded']);
    const last = provider.verifyWebhook(delivered[2]!.rawBody, delivered[2]!.headers);
    expect(last).toMatchObject({
      type: 'refund.succeeded',
      providerRefundId: refund.providerRefundId,
      refundStatus: 'SUCCEEDED',
      paymentStatus: null,
    });
  });

  it('refuses to refund an unpaid payment', async () => {
    const { provider } = setup();
    const { providerPaymentId } = await provider.createPayment(input());
    await expect(
      provider.refund({ providerPaymentId, amountMinor: 1, idempotencyKey: 'r', reason: 'ADMIN' }),
    ).rejects.toBeInstanceOf(PaymentProviderError);
  });
});

describe('FakePaymentProvider webhooks', () => {
  async function succeededDelivery() {
    const ctx = setup();
    const { providerPaymentId } = await ctx.provider.createPayment(input());
    await ctx.provider.complete(providerPaymentId);
    return { ...ctx, delivery: ctx.delivered[0]! };
  }

  it('rejects a tampered body', async () => {
    const { provider, delivery } = await succeededDelivery();
    const tampered = Buffer.from(delivery.rawBody.toString().replace('190850', '100'));
    expect(() => provider.verifyWebhook(tampered, delivery.headers)).toThrow(WebhookSignatureError);
  });

  it('rejects a signature from another secret, a missing header and garbage', async () => {
    const { provider, delivery } = await succeededDelivery();
    const other = new FakePaymentProvider({
      webhookSecret: 'another-secret-entirely',
      now: () => T0,
    });
    expect(() =>
      provider.verifyWebhook(delivery.rawBody, {
        [FAKE_SIGNATURE_HEADER]: other.sign(delivery.rawBody),
      }),
    ).toThrow(/does not match/);
    expect(() => provider.verifyWebhook(delivery.rawBody, {})).toThrow(/Missing/);
    expect(() =>
      provider.verifyWebhook(delivery.rawBody, { [FAKE_SIGNATURE_HEADER]: 't=abc,v1=zz' }),
    ).toThrow(/Malformed/);
  });

  it('rejects stale signatures (replay) but accepts within tolerance', async () => {
    const { provider, delivery, advance } = await succeededDelivery();
    advance(299);
    expect(provider.verifyWebhook(delivery.rawBody, delivery.headers).type).toBe(
      'payment.succeeded',
    );
    advance(2);
    expect(() => provider.verifyWebhook(delivery.rawBody, delivery.headers)).toThrow(/tolerance/);
    // A redelivery is re-signed now, so it verifies again with the same event id.
    const retry = provider.redeliver(delivery);
    expect(provider.verifyWebhook(retry.rawBody, retry.headers).providerEventId).toBe(
      delivery.eventId,
    );
  });

  it('rejects a correctly signed but malformed payload', () => {
    const { provider } = setup();
    const body = Buffer.from('{"id":"evt_x","type":"payment.exploded"}');
    expect(() =>
      provider.verifyWebhook(body, { [FAKE_SIGNATURE_HEADER]: provider.sign(body) }),
    ).toThrow(/malformed/);
  });

  it('produces duplicates with the same event id (for inbox dedupe tests)', async () => {
    const { provider, delivery, delivered } = await succeededDelivery();
    const copies = [provider.redeliver(delivery), provider.redeliver(delivery)];
    const ids = [delivery, ...copies].map(
      (d) => provider.verifyWebhook(d.rawBody, d.headers).providerEventId,
    );
    expect(new Set(ids).size).toBe(1);
    expect(delivered).toHaveLength(3); // onDelivery saw the original and both retries
  });

  it('produces deterministic out-of-order sequences', async () => {
    const { provider } = setup({ defaultOutcome: 'REQUIRE_ACTION', refundOutcome: 'PENDING' });
    const { providerPaymentId } = await provider.createPayment(input());
    await provider.complete(providerPaymentId);
    await provider.completeAction(providerPaymentId, true);
    const refund = await provider.refund({
      providerPaymentId,
      amountMinor: 1000,
      idempotencyKey: 'r1',
      reason: 'ADMIN',
    });
    await provider.settleRefund(refund.providerRefundId, 'SUCCEED');
    const inOrder = provider.takeDeliveries();
    expect(inOrder.map((d) => d.type)).toEqual([
      'payment.requires_action',
      'payment.succeeded',
      'refund.pending',
      'refund.succeeded',
    ]);
    expect(provider.deliveries()).toEqual([]);

    const shuffled = FakePaymentProvider.shuffle(inOrder, 42);
    expect(FakePaymentProvider.shuffle(inOrder, 42)).toEqual(shuffled);
    expect(shuffled.map((d) => d.eventId).sort()).toEqual(inOrder.map((d) => d.eventId).sort());
    expect(shuffled.map((d) => d.eventId)).not.toEqual(inOrder.map((d) => d.eventId));
    // Every event still verifies in any order; ordering is the consumer's problem.
    for (const d of shuffled)
      expect(() => provider.verifyWebhook(d.rawBody, d.headers)).not.toThrow();
  });

  it('requires a reasonably long secret', () => {
    expect(() => new FakePaymentProvider({ webhookSecret: 'short' })).toThrow(/16 characters/);
  });
});
