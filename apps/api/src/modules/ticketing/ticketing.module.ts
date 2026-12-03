import { Logger, Module } from '@nestjs/common';
import type { AppConfig } from '../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../platform/config/config.module.js';
import { TicketSigner } from './ticket-signer.js';

export function createTicketSigner(config: AppConfig): TicketSigner {
  if (!config.tickets.signingPrivateKeyPem) {
    // Config validation guarantees a key in production.
    new Logger('TicketingModule').warn(
      'TICKET_SIGNING_PRIVATE_KEY is not set: using an ephemeral key. Ticket QR codes issued ' +
        'now stop verifying after a restart.',
    );
  }
  return TicketSigner.fromPem(
    config.tickets.signingPrivateKeyPem,
    config.tickets.verifyPublicKeyPems,
  );
}

/**
 * Ticket signing and verification (docs/08 §5). Inject `TicketSigner` directly.
 * Issuing, listing and the scanner endpoint live in application/ and http/ (Phase 7b).
 */
@Module({
  providers: [{ provide: TicketSigner, useFactory: createTicketSigner, inject: [APP_CONFIG] }],
  exports: [TicketSigner],
})
export class TicketingModule {}
