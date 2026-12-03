import { Logger } from '@nestjs/common';
import type pg from 'pg';
import { nestLogSink } from '../../platform/logging/log-sink.js';
import type { PaymentDeps } from '../payments/application/record-payment-status.js';
import type { PaymentProvider } from '../payments/providers/payment-provider.interface.js';
import type { TicketSigner } from '../ticketing/ticket-signer.js';

/** Injection token for the dependencies of the checkout use cases in the API process. */
export const CHECKOUT_DEPS = Symbol('CHECKOUT_DEPS');

export function createCheckoutDeps(
  pool: pg.Pool,
  provider: PaymentProvider,
  signer: TicketSigner,
): PaymentDeps {
  return {
    pool,
    provider,
    signingKeyId: signer.keyId,
    logger: nestLogSink(new Logger('Checkout')),
  };
}
