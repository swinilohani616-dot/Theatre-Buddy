import { Module } from '@nestjs/common';
import { DB_POOL } from '../../platform/database/database.module.js';
import { createCheckoutDeps } from '../bookings/checkout-deps.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PAYMENT_PROVIDER } from '../payments/providers/payment-provider.interface.js';
import { ShowsModule } from '../shows/shows.module.js';
import { TicketSigner } from '../ticketing/ticket-signer.js';
import { TicketingModule } from '../ticketing/ticketing.module.js';
import { ADMIN_PAYMENT_DEPS } from './admin-operations.deps.js';
import { AdminBookingsController } from './http/admin-bookings.controller.js';
import { AdminShowOperationsController } from './http/admin-show-operations.controller.js';

/**
 * Phase 8B, admin operations: shows (schedule, prices, sales, cancellation with mass refund),
 * bookings (search, detail, refund), the live seat monitor and seat blocking. The mass refund
 * itself runs in the worker (`application/show-cancellation.ts`, registered in
 * worker-runtime.ts). Seat changes go through the reservations facade only.
 */
@Module({
  imports: [ShowsModule, PaymentsModule, TicketingModule],
  controllers: [AdminShowOperationsController, AdminBookingsController],
  providers: [
    {
      provide: ADMIN_PAYMENT_DEPS,
      useFactory: createCheckoutDeps,
      inject: [DB_POOL, PAYMENT_PROVIDER, TicketSigner],
    },
  ],
})
export class AdminOperationsModule {}
