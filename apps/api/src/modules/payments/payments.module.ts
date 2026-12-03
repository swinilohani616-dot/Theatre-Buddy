import { Logger, Module } from '@nestjs/common';
import type pg from 'pg';
import type { AppConfig } from '../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../platform/config/config.module.js';
import { DB_POOL } from '../../platform/database/database.module.js';
import { FakePaymentProvider } from './providers/fake-payment.provider.js';
import { FakeWebhookLoopback } from './providers/fake-webhook-loopback.js';
import { PAYMENT_PROVIDER, type PaymentProvider } from './providers/payment-provider.interface.js';
import { PgFakeProviderStore } from './providers/pg-fake-provider-store.js';
import { StripePaymentProvider } from './providers/stripe-payment.provider.js';

/**
 * Builds the provider selected by PAYMENT_PROVIDER (config validation guarantees its keys).
 * With a pool, the FAKE provider keeps its state in PostgreSQL, so the API and the worker
 * see the same simulated payments (Phase 8B); without one it is per process.
 */
export function createPaymentProvider(
  config: AppConfig,
  loopback?: FakeWebhookLoopback,
  pool?: pg.Pool,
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
    ...(pool && { store: new PgFakeProviderStore(pool) }),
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
      // The pool is optional so the module also wires up without a database (unit tests).
      inject: [APP_CONFIG, FakeWebhookLoopback, { token: DB_POOL, optional: true }],
    },
  ],
  exports: [PAYMENT_PROVIDER, FakeWebhookLoopback],
})
export class PaymentsModule {}
