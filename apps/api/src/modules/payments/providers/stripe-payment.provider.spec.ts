import { paymentIntentResponseSchema } from '@theatre-buddy/contracts';
import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { PaymentProviderError, WebhookSignatureError } from './payment-provider.interface.js';
import {
  mapStripePaymentIntentStatus,
  mapStripeRefundStatus,
  StripePaymentProvider,
} from './stripe-payment.provider.js';

// No real Stripe keys exist in this environment: every request goes to a mocked `fetch`
// behind the official SDK's own HTTP client, so request encoding, headers and response
// parsing are the SDK's real code paths.
const SECRET = 'sk_test_mocked_000000000000';
const PUBLISHABLE = 'pk_test_mocked_000000000000';
const WEBHOOK_SECRET = 'whsec_test_mocked_secret';

interface RecordedRequest {
  method: string;
  url: URL;
  headers: Headers;
  form: URLSearchParams;
}

type Responder = (req: RecordedRequest) => { status?: number; body: unknown };

function mockStripe(responder: Responder, options: { maxNetworkRetries?: number } = {}) {
  const requests: RecordedRequest[] = [];
  const fetchFn = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const req: RecordedRequest = {
      method: init?.method ?? 'GET',
      url: new URL(raw),
      headers: new Headers(init?.headers),
      form: new URLSearchParams(typeof init?.body === 'string' ? init.body : ''),
    };
    requests.push(req);
    const { status = 200, body } = responder(req);
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', 'request-id': `req_${requests.length}` },
      }),
    );
  };
  const provider = new StripePaymentProvider({
    secretKey: SECRET,
    publishableKey: PUBLISHABLE,
    webhookSecret: WEBHOOK_SECRET,
    httpClient: Stripe.createFetchHttpClient(fetchFn),
    maxNetworkRetries: options.maxNetworkRetries ?? 0,
  });
  return { provider, requests };
}

function paymentIntent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pi_123',
    object: 'payment_intent',
    amount: 190850,
    currency: 'inr',
    status: 'requires_payment_method',
    client_secret: 'pi_123_secret_abc',
    last_payment_error: null,
    latest_charge: null,
    metadata: { bookingId: 'booking-1', paymentId: 'payment-1' },
    ...overrides,
  };
}

const CREATE_INPUT = {
  paymentId: 'payment-1',
  bookingId: 'booking-1',
  amountMinor: 190850,
  currency: 'INR',
  idempotencyKey: 'pay-payment-1',
  customer: { email: 'asha@example.com' },
  returnUrl: 'http://localhost:5173/checkout/pending',
  expiresAt: new Date('2026-12-20T13:12:11Z'),
};

describe('StripePaymentProvider requests', () => {
  it('creates a PaymentIntent in minor units with metadata and our idempotency key', async () => {
    const { provider, requests } = mockStripe(() => ({ body: paymentIntent() }));
    const result = await provider.createPayment(CREATE_INPUT);

    expect(requests).toHaveLength(1);
    const [req] = requests;
    expect(req?.method).toBe('POST');
    expect(req?.url.href).toBe('https://api.stripe.com/v1/payment_intents');
    expect(req?.headers.get('idempotency-key')).toBe('pay-payment-1');
    expect(req?.headers.get('authorization')).toBe(`Bearer ${SECRET}`);
    expect(Object.fromEntries(req?.form ?? [])).toEqual({
      amount: '190850',
      currency: 'inr',
      'automatic_payment_methods[enabled]': 'true',
      description: 'Theatre Buddy booking booking-1',
      receipt_email: 'asha@example.com',
      'metadata[bookingId]': 'booking-1',
      'metadata[paymentId]': 'payment-1',
    });

    expect(result).toEqual({
      providerPaymentId: 'pi_123',
      status: 'CREATED',
      clientAction: {
        type: 'SDK_CHECKOUT',
        providerOrderId: 'pi_123',
        publicKey: PUBLISHABLE,
        clientSecret: 'pi_123_secret_abc',
        redirectUrl: null,
      },
    });
    // The client action is exactly what the API contract carries.
    expect(
      paymentIntentResponseSchema.safeParse({
        paymentId: 'payment-1',
        provider: 'STRIPE',
        status: result.status,
        clientAction: result.clientAction,
        amount: { amountMinor: 190850, currency: 'INR' },
      }).success,
    ).toBe(true);
  });

  it('retrieves a payment with the latest charge expanded and maps refunds', async () => {
    const { provider, requests } = mockStripe(() => ({
      body: paymentIntent({
        status: 'succeeded',
        latest_charge: { id: 'ch_1', object: 'charge', amount_refunded: 50000, refunded: false },
      }),
    }));
    const status = await provider.getPayment('pi_123');
    expect(requests[0]?.method).toBe('GET');
    expect(requests[0]?.url.pathname).toBe('/v1/payment_intents/pi_123');
    expect([...(requests[0]?.url.searchParams.entries() ?? [])]).toEqual([
      ['expand[0]', 'latest_charge'],
    ]);
    expect(status).toEqual({
      providerPaymentId: 'pi_123',
      status: 'PARTIALLY_REFUNDED',
      amountMinor: 190850,
      currency: 'INR',
      amountRefundedMinor: 50000,
      bookingId: 'booking-1',
      paymentId: 'payment-1',
      failure: null,
    });
  });

  it('reports the decline of a failed attempt', async () => {
    const { provider } = mockStripe(() => ({
      body: paymentIntent({
        last_payment_error: {
          type: 'card_error',
          code: 'card_declined',
          decline_code: 'insufficient_funds',
          message: 'Your card has insufficient funds.',
        },
      }),
    }));
    const status = await provider.getPayment('pi_123');
    expect(status.status).toBe('FAILED');
    expect(status.failure).toEqual({
      code: 'insufficient_funds',
      message: 'Your card has insufficient funds.',
    });
  });

  it('refunds with an idempotency key and maps our reason', async () => {
    const { provider, requests } = mockStripe(() => ({
      body: {
        id: 're_1',
        object: 'refund',
        amount: 190850,
        currency: 'inr',
        status: 'pending',
        payment_intent: 'pi_123',
      },
    }));
    const result = await provider.refund({
      providerPaymentId: 'pi_123',
      amountMinor: 190850,
      idempotencyKey: 'refund-payment-1',
      reason: 'DUPLICATE_PAYMENT',
    });
    expect(result).toEqual({ providerRefundId: 're_1', status: 'PENDING' });
    expect(requests[0]?.url.pathname).toBe('/v1/refunds');
    expect(requests[0]?.headers.get('idempotency-key')).toBe('refund-payment-1');
    expect(Object.fromEntries(requests[0]?.form ?? [])).toEqual({
      payment_intent: 'pi_123',
      amount: '190850',
      reason: 'duplicate',
      'metadata[reason]': 'DUPLICATE_PAYMENT',
    });

    // Reasons Stripe has no equivalent for are only kept in metadata.
    await provider.refund({
      providerPaymentId: 'pi_123',
      amountMinor: 100,
      idempotencyKey: 'refund-late',
      reason: 'LATE_PAYMENT_NO_SEATS',
    });
    expect(requests[1]?.form.has('reason')).toBe(false);
    expect(requests[1]?.form.get('metadata[reason]')).toBe('LATE_PAYMENT_NO_SEATS');
  });

  it('cancels, and treats an already-cancelled intent as success', async () => {
    let calls = 0;
    const { provider, requests } = mockStripe((req) => {
      calls += 1;
      if (req.method === 'POST' && calls === 1) {
        return {
          status: 400,
          body: {
            error: {
              type: 'invalid_request_error',
              code: 'payment_intent_unexpected_state',
              message: 'This PaymentIntent has already been canceled.',
            },
          },
        };
      }
      return { body: paymentIntent({ status: 'canceled' }) };
    });
    await expect(provider.cancelPayment('pi_123')).resolves.toBeUndefined();
    expect(requests.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      'POST /v1/payment_intents/pi_123/cancel',
      'GET /v1/payment_intents/pi_123',
    ]);
  });

  it('refuses to treat a succeeded intent as cancelled', async () => {
    const { provider } = mockStripe((req) =>
      req.method === 'POST'
        ? {
            status: 400,
            body: {
              error: {
                type: 'invalid_request_error',
                code: 'payment_intent_unexpected_state',
                message:
                  'You cannot cancel this PaymentIntent because it has a status of succeeded.',
              },
            },
          }
        : { body: paymentIntent({ status: 'succeeded' }) },
    );
    const error = await provider.cancelPayment('pi_123').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PaymentProviderError);
    expect((error as PaymentProviderError).retryable).toBe(false);
    expect((error as PaymentProviderError).providerCode).toBe('payment_intent_unexpected_state');
  });

  it('wraps provider failures as 502 PAYMENT_PROVIDER_ERROR, retryable only when safe', async () => {
    const outage = mockStripe(() => ({
      status: 500,
      body: { error: { type: 'api_error', message: 'Something went wrong' } },
    }));
    const serverError = await outage.provider.createPayment(CREATE_INPUT).catch((e: unknown) => e);
    expect(serverError).toBeInstanceOf(PaymentProviderError);
    expect((serverError as PaymentProviderError).status).toBe(502);
    expect((serverError as PaymentProviderError).code).toBe('PAYMENT_PROVIDER_ERROR');
    expect((serverError as PaymentProviderError).retryable).toBe(true);

    const invalid = mockStripe(() => ({
      status: 400,
      body: {
        error: {
          type: 'invalid_request_error',
          code: 'amount_too_small',
          message: 'Amount must be at least ₹0.50 inr',
        },
      },
    }));
    const badRequest = await invalid.provider.createPayment(CREATE_INPUT).catch((e: unknown) => e);
    expect((badRequest as PaymentProviderError).retryable).toBe(false);
    expect((badRequest as PaymentProviderError).providerCode).toBe('amount_too_small');
  });

  it('retries network failures with the same idempotency key', async () => {
    let attempt = 0;
    const { provider, requests } = mockStripe(
      () => {
        attempt += 1;
        return attempt === 1
          ? { status: 503, body: { error: { type: 'api_error', message: 'busy' } } }
          : { body: paymentIntent() };
      },
      { maxNetworkRetries: 1 },
    );
    await provider.createPayment(CREATE_INPUT);
    expect(requests).toHaveLength(2);
    expect(requests.map((r) => r.headers.get('idempotency-key'))).toEqual([
      'pay-payment-1',
      'pay-payment-1',
    ]);
  });
});

describe('Stripe status mapping', () => {
  it.each([
    ['requires_payment_method', null, 'CREATED'],
    ['requires_payment_method', { code: 'card_declined' }, 'FAILED'],
    ['requires_confirmation', null, 'CREATED'],
    ['requires_action', null, 'REQUIRES_ACTION'],
    ['processing', null, 'PROCESSING'],
    ['requires_capture', null, 'PROCESSING'],
    ['succeeded', null, 'SUCCEEDED'],
    ['canceled', null, 'CANCELLED'],
    ['some_future_status', null, 'PROCESSING'],
  ] as const)('%s (error: %j) → %s', (status, lastError, expected) => {
    expect(mapStripePaymentIntentStatus({ status, last_payment_error: lastError })).toBe(expected);
  });

  it('reads refunds from an expanded charge only', () => {
    expect(
      mapStripePaymentIntentStatus({
        status: 'succeeded',
        latest_charge: { amount_refunded: 100, refunded: true },
      }),
    ).toBe('REFUNDED');
    expect(mapStripePaymentIntentStatus({ status: 'succeeded', latest_charge: 'ch_1' })).toBe(
      'SUCCEEDED',
    );
  });

  it.each([
    ['succeeded', 'SUCCEEDED'],
    ['pending', 'PENDING'],
    ['requires_action', 'PENDING'],
    ['failed', 'FAILED'],
    ['canceled', 'FAILED'],
    [null, 'PENDING'],
  ] as const)('refund %s → %s', (status, expected) => {
    expect(mapStripeRefundStatus(status)).toBe(expected);
  });
});

describe('StripePaymentProvider webhooks', () => {
  const { provider } = mockStripe(() => ({ body: {} }));

  function event(type: string, object: Record<string, unknown>) {
    return JSON.stringify({
      id: `evt_${type.replaceAll('.', '_')}`,
      object: 'event',
      type,
      created: 1766235600,
      api_version: Stripe.API_VERSION,
      livemode: false,
      data: { object },
    });
  }

  function signed(payload: string, timestamp?: number) {
    return {
      'stripe-signature': Stripe.webhooks.generateTestHeaderString({
        payload,
        secret: WEBHOOK_SECRET,
        ...(timestamp === undefined ? {} : { timestamp }),
      }),
    };
  }

  it('verifies a valid payment_intent.succeeded on the raw body and maps it', () => {
    const payload = event(
      'payment_intent.succeeded',
      paymentIntent({ status: 'succeeded', amount_received: 190850 }),
    );
    const result = provider.verifyWebhook(Buffer.from(payload), signed(payload));
    expect(result).toMatchObject({
      provider: 'STRIPE',
      providerEventId: 'evt_payment_intent_succeeded',
      providerEventType: 'payment_intent.succeeded',
      type: 'payment.succeeded',
      providerPaymentId: 'pi_123',
      paymentStatus: 'SUCCEEDED',
      amountMinor: 190850,
      currency: 'INR',
      bookingId: 'booking-1',
      paymentId: 'payment-1',
      failure: null,
    });
    expect(result.occurredAt.toISOString()).toBe('2025-12-20T13:00:00.000Z');
  });

  it('maps payment failures with the decline reason', () => {
    const payload = event(
      'payment_intent.payment_failed',
      paymentIntent({
        last_payment_error: { code: 'card_declined', message: 'Your card was declined.' },
      }),
    );
    const result = provider.verifyWebhook(Buffer.from(payload), signed(payload));
    expect(result.type).toBe('payment.failed');
    expect(result.paymentStatus).toBe('FAILED');
    expect(result.failure).toEqual({ code: 'card_declined', message: 'Your card was declined.' });
  });

  it('maps refund events by refund status', () => {
    const refund = (status: string) => ({
      id: 're_1',
      object: 'refund',
      amount: 1000,
      currency: 'inr',
      status,
      payment_intent: 'pi_123',
    });
    const cases = [
      ['refund.updated', 'succeeded', 'refund.succeeded'],
      ['refund.created', 'pending', 'refund.pending'],
      ['refund.failed', 'failed', 'refund.failed'],
    ] as const;
    for (const [type, status, expected] of cases) {
      const payload = event(type, refund(status));
      const result = provider.verifyWebhook(Buffer.from(payload), signed(payload));
      expect(result.type).toBe(expected);
      expect(result.providerRefundId).toBe('re_1');
      expect(result.providerPaymentId).toBe('pi_123');
    }
  });

  it('marks unrelated events as ignored', () => {
    const payload = event('customer.created', { id: 'cus_1', object: 'customer' });
    expect(provider.verifyWebhook(Buffer.from(payload), signed(payload)).type).toBe('ignored');
  });

  it('rejects a tampered body', () => {
    const payload = event('payment_intent.succeeded', paymentIntent({ status: 'succeeded' }));
    const headers = signed(payload);
    const tampered = payload.replace('190850', '100');
    expect(() => provider.verifyWebhook(Buffer.from(tampered), headers)).toThrow(
      WebhookSignatureError,
    );
  });

  it('rejects a re-serialised body (signature is over the raw bytes)', () => {
    const payload = event('payment_intent.succeeded', paymentIntent({ status: 'succeeded' }));
    const headers = signed(payload);
    const reformatted = JSON.stringify(JSON.parse(payload), null, 2);
    expect(() => provider.verifyWebhook(Buffer.from(reformatted), headers)).toThrow(
      WebhookSignatureError,
    );
  });

  it('rejects an expired timestamp (replay) and a wrong secret', () => {
    const payload = event('payment_intent.succeeded', paymentIntent({ status: 'succeeded' }));
    const stale = signed(payload, Math.floor(Date.now() / 1000) - 600);
    expect(() => provider.verifyWebhook(Buffer.from(payload), stale)).toThrow(
      /timestamp outside the tolerance zone/i,
    );
    const wrongSecret = {
      'stripe-signature': Stripe.webhooks.generateTestHeaderString({
        payload,
        secret: 'whsec_someone_else',
      }),
    };
    expect(() => provider.verifyWebhook(Buffer.from(payload), wrongSecret)).toThrow(
      WebhookSignatureError,
    );
  });

  it('rejects a missing signature header with 400 WEBHOOK_SIGNATURE_INVALID', () => {
    const payload = event('payment_intent.succeeded', paymentIntent());
    const error = (() => {
      try {
        provider.verifyWebhook(Buffer.from(payload), {});
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(WebhookSignatureError);
    expect((error as WebhookSignatureError).status).toBe(400);
    expect((error as WebhookSignatureError).code).toBe('WEBHOOK_SIGNATURE_INVALID');
  });

  it('accepts the header in any case', () => {
    const payload = event('payment_intent.processing', paymentIntent({ status: 'processing' }));
    const headers = { 'Stripe-Signature': signed(payload)['stripe-signature'] };
    expect(provider.verifyWebhook(Buffer.from(payload), headers).type).toBe('payment.processing');
  });
});
