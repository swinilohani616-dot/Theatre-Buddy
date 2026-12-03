import { Logger, Module } from '@nestjs/common';
import type { AppConfig } from '../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../platform/config/config.module.js';
import { FakePaymentProvider } from './providers/fake-payment.provider.js';
import { PAYMENT_PROVIDER, type PaymentProvider } from './providers/payment-provider.interface.js';
import { StripePaymentProvider } from './providers/stripe-payment.provider.js';

/** Builds the provider selected by PAYMENT_PROVIDER (config validation guarantees its keys). */
export function createPaymentProvider(config: AppConfig): PaymentProvider {
  if (config.payments.provider === 'STRIPE') {
    const stripe = config.payments.stripe;
    if (!stripe) throw new Error('PAYMENT_PROVIDER=STRIPE needs the STRIPE_* keys');
    return new StripePaymentProvider(stripe);
  }
  new Logger('PaymentsModule').warn(
    'PAYMENT_PROVIDER=FAKE: payments are simulated (development and tests only).',
  );
  return new FakePaymentProvider({ webhookSecret: config.payments.fakeWebhookSecret });
}

/**
 * Payment provider wiring (docs/07 §7). Inject with `@Inject(PAYMENT_PROVIDER)`.
 * Checkout, webhook and reconciliation endpoints arrive in Phase 7b.
 */
@Module({
  providers: [
    { provide: PAYMENT_PROVIDER, useFactory: createPaymentProvider, inject: [APP_CONFIG] },
  ],
  exports: [PAYMENT_PROVIDER],
})
export class PaymentsModule {}
