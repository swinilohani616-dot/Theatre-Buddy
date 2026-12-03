/**
 * "Show cancelled" email (Phase 8B): the theatre cancelled the show, the tickets are void and
 * the full amount is refunded. Same escaping rules as the confirmation email.
 */
import { formatMoney, type Money } from '@theatre-buddy/contracts';
import {
  escapeHtml,
  formatShowTime,
  sanitizeHeaderText,
  type EmailMessage,
} from './booking-confirmation-email.js';

export interface ShowCancelledInput {
  customerName?: string | null;
  bookingRef: string;
  eventTitle: string;
  venueName: string;
  hallName: string;
  startsAt: Date;
  timezone: string;
  seats: readonly string[];
  /** What is refunded (zero for a free booking). */
  refund: Money;
  reason: string;
  locale?: string;
}

export function renderShowCancelledEmail(input: ShowCancelledInput): EmailMessage {
  const locale = input.locale ?? 'en-IN';
  const showTime = formatShowTime(input.startsAt, input.timezone, locale);
  const refund = formatMoney(input.refund, locale);
  const greeting = input.customerName ? `Hi ${input.customerName},` : 'Hi,';
  const subject = sanitizeHeaderText(`Cancelled: ${input.eventTitle}, ${showTime}`);
  const refundLine =
    input.refund.amountMinor > 0
      ? `We are refunding ${refund} to the card you paid with. Banks usually show it within 5–7 working days.`
      : 'This booking was free, so there is nothing to refund.';
  const lines = [
    `${input.venueName} has cancelled ${input.eventTitle} on ${showTime} (${input.hallName}).`,
    `Reason: ${input.reason}`,
    `Booking ${input.bookingRef}, seats ${input.seats.join(', ')}: your tickets are no longer valid.`,
    refundLine,
    'We are sorry for the change of plans.',
  ];
  const e = escapeHtml;
  const html = [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${e(subject)}</title></head>`,
    '<body style="margin:0;padding:24px;background:#f6f5f2;font-family:Arial,Helvetica,sans-serif;color:#1d1d24">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px">',
    `<p style="margin:0 0 8px">${e(greeting)}</p>`,
    `<h1 style="font-size:20px;margin:0 0 16px">${e(input.eventTitle)} is cancelled</h1>`,
    ...lines.map((line) => `<p style="margin:0 0 12px">${e(line)}</p>`),
    '<p style="margin:16px 0 0;color:#5b5b66">Theatre Buddy</p>',
    '</div></body></html>',
  ].join('');
  return {
    subject,
    html,
    text: [greeting, '', ...lines, '', 'Theatre Buddy'].join('\n'),
    attachments: [],
  };
}
