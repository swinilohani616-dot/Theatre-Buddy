import { Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { AppConfig } from '../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../platform/config/config.module.js';
import { EMAIL_SENDER, SmtpEmailSender, type EmailSender } from './smtp-email-sender.js';

/**
 * Email delivery. Inject with `@Inject(EMAIL_SENDER)`. The SMTP connection is opened lazily on
 * the first send, so booting the API does not require a mail server.
 * The booking-confirmation job (application/confirmation-email.job.ts) runs in the worker.
 */
@Module({
  providers: [
    {
      provide: EMAIL_SENDER,
      useFactory: (config: AppConfig) => new SmtpEmailSender(config.email),
      inject: [APP_CONFIG],
    },
  ],
  exports: [EMAIL_SENDER],
})
export class NotificationsModule implements OnApplicationShutdown {
  constructor(@Inject(EMAIL_SENDER) private readonly sender: EmailSender) {}

  onApplicationShutdown(): void {
    this.sender.close();
  }
}
