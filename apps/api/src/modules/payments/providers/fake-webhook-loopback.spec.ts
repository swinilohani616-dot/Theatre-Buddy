import { describe, expect, it } from 'vitest';
import { FakePaymentProvider } from './fake-payment.provider.js';
import { FakeWebhookLoopback } from './fake-webhook-loopback.js';

describe('FAKE webhook loopback', () => {
  it('delivers webhooks asynchronously, and not while paused', async () => {
    const loopback = new FakeWebhookLoopback();
    const received: string[] = [];
    loopback.attach((delivery) => {
      received.push(delivery.type);
      return Promise.resolve();
    });
    const provider = new FakePaymentProvider({
      webhookSecret: 'x'.repeat(16),
      onDelivery: loopback.receive,
    });
    const created = await provider.createPayment({
      paymentId: 'p1',
      bookingId: 'b1',
      amountMinor: 100,
      currency: 'INR',
      idempotencyKey: 'k1',
      customer: { email: 'a@b.c' },
      returnUrl: 'http://x.test/r',
      expiresAt: new Date(),
    });
    await provider.complete(created.providerPaymentId, 'DECLINE');
    expect(received).toEqual([]); // not synchronous: the provider call returns first
    await loopback.settled();
    expect(received).toEqual(['payment.failed']);

    loopback.pause();
    await provider.complete(created.providerPaymentId, 'SUCCEED');
    await loopback.settled();
    expect(received).toEqual(['payment.failed']);
    expect(provider.deliveries().map((d) => d.type)).toEqual([
      'payment.failed',
      'payment.succeeded',
    ]);
  });
});
