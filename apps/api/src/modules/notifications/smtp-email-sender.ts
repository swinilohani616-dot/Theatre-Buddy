import nodemailer, { type Transporter } from 'nodemailer';
import { sanitizeHeaderText, type EmailMessage } from './booking-confirmation-email.js';

export interface OutgoingEmail extends EmailMessage {
  to: string;
  /** Extra headers, e.g. a stable `X-Theatre-Buddy-Booking` for support searches. */
  headers?: Record<string, string>;
}

export interface EmailSender {
  send(email: OutgoingEmail): Promise<{ messageId: string }>;
  close(): void;
}

/** Injection token for the EmailSender. */
export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

/**
 * Sends mail over SMTP (`SMTP_URL`; Mailpit at smtp://localhost:1025 in development).
 * Delivery is at-least-once from the outbox (docs/07 §9): the caller deduplicates per
 * booking + template before calling.
 */
export class SmtpEmailSender implements EmailSender {
  private readonly transport: Transporter;

  constructor(private readonly options: { smtpUrl: string; from: string }) {
    this.transport = nodemailer.createTransport(options.smtpUrl);
  }

  async send(email: OutgoingEmail): Promise<{ messageId: string }> {
    const info = (await this.transport.sendMail({
      from: this.options.from,
      to: email.to,
      subject: sanitizeHeaderText(email.subject, 200),
      html: email.html,
      text: email.text,
      attachments: email.attachments.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
        ...(a.cid ? { cid: a.cid, contentDisposition: 'inline' as const } : {}),
      })),
      ...(email.headers ? { headers: email.headers } : {}),
    })) as { messageId: string };
    return { messageId: info.messageId };
  }

  close(): void {
    this.transport.close();
  }
}
