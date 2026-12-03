/**
 * Booking confirmation email (docs/07 §7.2 "send email", copy per docs/11 §9).
 *
 * QR codes are attached as PNG images referenced by Content-ID (`<img src="cid:…">`), not
 * inline SVG: Gmail and Outlook strip or refuse to render SVG (and `data:` URIs) in mail, so an
 * inline SVG would leave most customers without a scannable code. CID images display inline in
 * every major client and stay attached for offline use.
 *
 * Every value from customers, theatre admins or the catalog is HTML-escaped; links must be
 * http(s); the subject has control characters removed.
 */
import { formatMoney, type Money } from '@theatre-buddy/contracts';
import { ticketQrPng } from '../ticketing/qr.js';

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
  /** Content-ID for inline images (`cid:` URLs in the HTML). */
  cid?: string;
}

export interface EmailMessage {
  subject: string;
  html: string;
  text: string;
  attachments: EmailAttachment[];
}

export interface BookingConfirmationInput {
  customerName?: string | null;
  bookingRef: string;
  eventTitle: string;
  venueName: string;
  venueAddress?: string | null;
  hallName: string;
  startsAt: Date;
  /** IANA zone of the theatre: show times are shown in the theatre's local time. */
  timezone: string;
  seats: ReadonlyArray<{ label: string; category: string }>;
  total: Money;
  /** One per seat; `token` is the signed QR token from TicketSigner. */
  tickets: ReadonlyArray<{ seatLabel: string; token: string }>;
  /** Link to the booking page. Ignored unless it is an http(s) URL. */
  bookingUrl?: string | null;
  locale?: string;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

/** Removes control characters (header injection) and collapses whitespace. */
export function sanitizeHeaderText(value: string, maxLength = 150): string {
  const withoutControls = Array.from(value, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 0x20 || code === 0x7f ? ' ' : ch;
  }).join('');
  const clean = withoutControls.replace(/\s+/g, ' ').trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength - 1)}…` : clean;
}

function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function formatShowTime(startsAt: Date, timezone: string, locale = 'en-IN'): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(startsAt);
}

function seatSummary(seats: BookingConfirmationInput['seats']): string {
  return seats.map((seat) => `${seat.label} (${seat.category})`).join(', ');
}

export async function renderBookingConfirmationEmail(
  input: BookingConfirmationInput,
): Promise<EmailMessage> {
  const locale = input.locale ?? 'en-IN';
  const showTime = formatShowTime(input.startsAt, input.timezone, locale);
  const total = formatMoney(input.total, locale);
  const seats = seatSummary(input.seats);
  const bookingUrl = safeUrl(input.bookingUrl);
  const theatre = `${input.venueName}, ${input.hallName}`;
  const greeting = input.customerName ? `Hi ${input.customerName},` : 'Hi,';

  const attachments: EmailAttachment[] = await Promise.all(
    input.tickets.map(async (ticket, index) => ({
      filename: `ticket-${ticket.seatLabel.replace(/[^A-Za-z0-9-]/g, '') || index + 1}.png`,
      content: await ticketQrPng(ticket.token),
      contentType: 'image/png',
      cid: `ticket-${index + 1}@theatrebuddy`,
    })),
  );

  const subject = sanitizeHeaderText(`Booked: ${input.eventTitle}, ${showTime}`);

  const e = escapeHtml;
  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 16px 4px 0;color:#5b5b66;vertical-align:top">${e(label)}</td>` +
    `<td style="padding:4px 0;font-weight:600">${e(value)}</td></tr>`;
  const ticketBlocks = input.tickets
    .map(
      (ticket, index) =>
        `<td style="padding:8px;text-align:center;vertical-align:top">` +
        `<img src="cid:ticket-${index + 1}@theatrebuddy" width="200" height="200" ` +
        `alt="${e(`QR code for seat ${ticket.seatLabel}`)}" style="display:block;margin:0 auto">` +
        `<div style="margin-top:4px;font-weight:600">Seat ${e(ticket.seatLabel)}</div></td>`,
    )
    .join('');

  const html = [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${e(subject)}</title></head>`,
    '<body style="margin:0;padding:24px;background:#f6f5f2;font-family:Arial,Helvetica,sans-serif;color:#1d1d24">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px">',
    `<p style="margin:0 0 8px">${e(greeting)}</p>`,
    `<h1 style="font-size:22px;margin:0 0 16px">Booked: ${e(input.eventTitle)}</h1>`,
    '<table role="presentation" style="border-collapse:collapse;font-size:15px">',
    row('Show time', showTime),
    row('Theatre', theatre),
    input.venueAddress ? row('Address', input.venueAddress) : '',
    row('Seats', seats),
    row('Paid', total),
    row('Booking reference', input.bookingRef),
    '</table>',
    '<p style="margin:20px 0 8px">Show the QR code for each seat at the entrance. Each code works once.</p>',
    `<table role="presentation" style="border-collapse:collapse"><tr>${ticketBlocks}</tr></table>`,
    bookingUrl
      ? `<p style="margin:20px 0 0"><a href="${e(bookingUrl)}" style="color:#7a2e8e;font-weight:600">View your booking</a></p>`
      : '',
    '<p style="margin:20px 0 0;color:#5b5b66;font-size:13px">Enjoy the show.<br>Theatre Buddy</p>',
    '</div></body></html>',
  ]
    .filter(Boolean)
    .join('\n');

  const text = [
    greeting,
    '',
    `Booked: ${input.eventTitle}`,
    '',
    `Show time: ${showTime}`,
    `Theatre: ${theatre}`,
    ...(input.venueAddress ? [`Address: ${input.venueAddress}`] : []),
    `Seats: ${seats}`,
    `Paid: ${total}`,
    `Booking reference: ${input.bookingRef}`,
    '',
    'Show the QR code for each seat at the entrance. Each code works once.',
    'The QR codes are attached to this email.',
    ...(bookingUrl ? ['', `View your booking: ${bookingUrl}`] : []),
    '',
    'Enjoy the show.',
    'Theatre Buddy',
  ].join('\n');

  return { subject, html, text, attachments };
}
