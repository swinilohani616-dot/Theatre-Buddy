import { Logger, Module } from '@nestjs/common';
import type { AppConfig } from '../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../platform/config/config.module.js';
import { FakePaymentProvider } from './providers/fake-payment.provider.js';
import { FakeWebhookLoopback } from './providers/fake-webhook-loopback.js';
import { PAYMENT_PROVIDER, type PaymentProvider } from './providers/payment-provider.interface.js';
import { StripePaymentProvider } from './providers/stripe-payment.provider.js';

/** Builds the provider selected by PAYMENT_PROVIDER (config validation guarantees its keys). */
export function createPaymentProvider(
  config: AppConfig,
  loopback?: FakeWebhookLoopback,
): PaymentProvider {
  if (config.payments.provider === 'STRIPE') {
    const stripe = config.payments.stripe;
    if (!stripe) throw new Error('PAYMENT_PROVIDER=STRIPE needs the STRIPE_* keys');
    return new StripePaymentProvider(stripe);
  }
  new Logger('PaymentsModule').warn(
    'PAYMENT_PROVIDER=FAKE: payments are simulated (development and tests only).',
  );
  return new FakePaymentProvider({
    webhookSecret: config.payments.fakeWebhookSecret,
    // Its webhooks are delivered back to our own webhook handling (see FakeWebhookLoopback).
    ...(loopback && { onDelivery: loopback.receive }),
  });
}

/**
 * Payment provider wiring (docs/07 §7). Inject with `@Inject(PAYMENT_PROVIDER)`. The HTTP
 * endpoints (payments, webhooks) are registered by BookingsModule, which owns checkout.
 */
@Module({
  providers: [
    FakeWebhookLoopback,
    {
      provide: PAYMENT_PROVIDER,
      useFactory: createPaymentProvider,
      inject: [APP_CONFIG, FakeWebhookLoopback],
    },
  ],
  exports: [PAYMENT_PROVIDER, FakeWebhookLoopback],
})
export class PaymentsModule {}
