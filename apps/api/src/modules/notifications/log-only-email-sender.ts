import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../../platform/config/config.schema.js';
import type { LogSink } from '../../platform/logging/log-sink.js';
import { SmtpEmailSender, type EmailSender, type OutgoingEmail } from './smtp-email-sender.js';

/**
 * Demo deployments without SMTP (DEMO_MODE, no SMTP_URL): emails are logged instead of
 * sent, and count as delivered so the confirmation queue does not retry forever. Tickets are
 * still issued and shown in "My bookings". The recipient is not logged (personal data).
 */
export class LogOnlyEmailSender implements EmailSender {
  constructor(private readonly logger?: LogSink) {}

  send(email: OutgoingEmail): Promise<{ messageId: string }> {
    const messageId = `demo-${randomUUID()}`;
    this.logger?.info(
      { messageId, subject: email.subject },
      'Demo mode: email not sent (no SMTP_URL)',
    );
    return Promise.resolve({ messageId });
  }

  close(): void {}
}

/** SMTP when configured; in demo mode without SMTP, the log-only sender. */
export function createEmailSender(config: AppConfig, logger?: LogSink): EmailSender {
  return config.demo && !config.email.configured
    ? new LogOnlyEmailSender(logger)
    : new SmtpEmailSender(config.email);
}
