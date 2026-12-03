import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { ConfigModule } from '../../platform/config/config.module.js';
import { loadConfig } from '../../platform/config/load-config.js';
import { EMAIL_SENDER } from '../notifications/smtp-email-sender.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { TicketSigner } from '../ticketing/ticket-signer.js';
import { TicketingModule } from '../ticketing/ticketing.module.js';
import { PaymentsModule } from './payments.module.js';
import { FakePaymentProvider } from './providers/fake-payment.provider.js';
import { PAYMENT_PROVIDER, type PaymentProvider } from './providers/payment-provider.interface.js';
import { StripePaymentProvider } from './providers/stripe-payment.provider.js';

async function boot(env: Record<string, string>) {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgres://u:p@localhost:5433/db',
    ...env,
  });
  @Module({
    imports: [ConfigModule.forRoot(config), PaymentsModule, TicketingModule, NotificationsModule],
  })
  class TestModule {}
  return NestFactory.createApplicationContext(TestModule, { logger: false });
}

describe('Phase 7a module wiring (no database)', () => {
  it('provides the FAKE provider, a ticket signer and an email sender by default', async () => {
    const app = await boot({});
    try {
      expect(app.get<PaymentProvider>(PAYMENT_PROVIDER)).toBeInstanceOf(FakePaymentProvider);
      const signer = app.get(TicketSigner);
      expect(
        signer.verify(
          signer.sign({
            ticketId: '0193b2a4-7c1e-7a3b-9f00-1234567890ab',
            showId: '0193b2a4-7c1e-7a3b-9f00-1234567890ac',
            seatLabel: 'A1',
            bookingRef: 'TB7K3M9Q',
            issuedAt: new Date(),
          }),
        ).result,
      ).toBe('VALID');
      expect(app.get(EMAIL_SENDER)).toBeDefined();
    } finally {
      await app.close();
    }
  });

  it('provides the Stripe adapter when configured (no network call at boot)', async () => {
    const app = await boot({
      PAYMENT_PROVIDER: 'STRIPE',
      STRIPE_SECRET_KEY: 'sk_test_wiring',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_wiring',
      STRIPE_WEBHOOK_SECRET: 'whsec_wiring',
    });
    try {
      const provider = app.get<PaymentProvider>(PAYMENT_PROVIDER);
      expect(provider).toBeInstanceOf(StripePaymentProvider);
      expect(provider.name).toBe('STRIPE');
    } finally {
      await app.close();
    }
  });
});
