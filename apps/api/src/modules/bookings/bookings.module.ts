import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import type pg from 'pg';
import { DB_POOL } from '../../platform/database/database.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ingestWebhook } from '../payments/application/webhooks.js';
import { PaymentsController } from '../payments/http/payments.controller.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { FakeWebhookLoopback } from '../payments/providers/fake-webhook-loopback.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from '../payments/providers/payment-provider.interface.js';
import { TicketsController } from '../ticketing/http/tickets.controller.js';
import { TicketSigner } from '../ticketing/ticket-signer.js';
import { TicketingModule } from '../ticketing/ticketing.module.js';
import { CHECKOUT_DEPS, createCheckoutDeps } from './checkout-deps.js';
import { BookingsController } from './http/bookings.controller.js';

/**
 * Checkout (docs/07 §6–§8): bookings, payments, webhooks and tickets over HTTP. The use cases
 * are plain functions over the pool; the worker runs the background parts (webhook inbox,
 * booking expiry, reconciliation, refunds, confirmation emails) from the same functions.
 */
@Module({
  imports: [IdentityModule, PaymentsModule, TicketingModule, NotificationsModule],
  controllers: [BookingsController, PaymentsController, TicketsController],
  providers: [
    {
      provide: CHECKOUT_DEPS,
      useFactory: createCheckoutDeps,
      inject: [DB_POOL, PAYMENT_PROVIDER, TicketSigner],
    },
  ],
})
export class BookingsModule implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    private readonly loopback: FakeWebhookLoopback,
  ) {}

  /** FAKE provider only: its webhooks come back in through the same inbox as real ones. */
  onModuleInit(): void {
    this.loopback.attach((delivery) =>
      ingestWebhook(this.pool, this.provider, delivery.rawBody, delivery.headers),
    );
  }
}
