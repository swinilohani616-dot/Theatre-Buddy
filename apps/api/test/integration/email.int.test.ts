import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { renderBookingConfirmationEmail } from '../../src/modules/notifications/booking-confirmation-email.js';
import { SmtpEmailSender } from '../../src/modules/notifications/smtp-email-sender.js';
import { TicketSigner } from '../../src/modules/ticketing/ticket-signer.js';

// Sends real mail through Mailpit (infra/docker; SMTP :1025, API :8025) and reads it back.
const SMTP_URL = process.env.SMTP_URL ?? 'smtp://localhost:1025';
const MAILPIT_API = process.env.MAILPIT_API_URL ?? 'http://localhost:8025/api/v1';

interface MailpitSummary {
  ID: string;
  Subject: string;
}

interface MailpitMessage {
  ID: string;
  Subject: string;
  From: { Address: string; Name: string };
  To: Array<{ Address: string }>;
  HTML: string;
  Text: string;
  Inline: Array<{ FileName: string; ContentType: string; ContentID: string; PartID: string }>;
  Attachments: Array<{ FileName: string; ContentType: string }>;
}

async function mailpit<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${MAILPIT_API}${path}`, init);
  if (!res.ok) throw new Error(`Mailpit ${init?.method ?? 'GET'} ${path}: ${res.status}`);
  return (await res.json()) as T;
}

/** Polls Mailpit search until a message with this unique marker appears. */
async function findBySubject(marker: string): Promise<MailpitSummary[]> {
  const query = encodeURIComponent(`subject:"${marker}"`);
  for (let attempt = 0; attempt < 50; attempt++) {
    const result = await mailpit<{ messages: MailpitSummary[] }>(`/search?query=${query}`);
    if (result.messages.length > 0) return result.messages;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return [];
}

const created: string[] = [];
const sender = new SmtpEmailSender({
  smtpUrl: SMTP_URL,
  from: 'Theatre Buddy <tickets@theatrebuddy.local>',
});

afterAll(async () => {
  sender.close();
  if (created.length > 0) {
    // Mailpit answers a plain-text "ok", not JSON.
    const res = await fetch(`${MAILPIT_API}/messages`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ IDs: created }),
    });
    expect(res.ok).toBe(true);
  }
});

describe('booking confirmation email via SMTP (Mailpit)', () => {
  it('delivers subject, both bodies and inline QR images, with hostile input escaped', async () => {
    const marker = `itest-${randomUUID()}`;
    const signer = TicketSigner.fromPem(undefined);
    const showId = randomUUID();
    const tokens = ['G9', 'G10'].map((seatLabel) =>
      signer.sign({
        ticketId: randomUUID(),
        showId,
        seatLabel,
        bookingRef: 'TB7K3M9Q',
        issuedAt: new Date(),
      }),
    );
    const email = await renderBookingConfirmationEmail({
      customerName: '<b>Asha</b>',
      bookingRef: 'TB7K3M9Q',
      eventTitle: `The Long Night ${marker}`,
      venueName: 'Galaxy <Cinemas>',
      hallName: 'Audi 3',
      startsAt: new Date('2026-12-20T14:30:00Z'),
      timezone: 'Asia/Kolkata',
      seats: [
        { label: 'G9', category: 'Premium' },
        { label: 'G10', category: 'Premium' },
      ],
      total: { amountMinor: 191750, currency: 'INR' },
      tickets: [
        { seatLabel: 'G9', token: tokens[0]! },
        { seatLabel: 'G10', token: tokens[1]! },
      ],
      bookingUrl: 'http://localhost:5173/bookings/abc',
    });

    const { messageId } = await sender.send({
      ...email,
      to: 'asha@example.com',
      headers: { 'X-Theatre-Buddy-Booking': 'TB7K3M9Q' },
    });
    expect(messageId).toMatch(/^<.+>$/);

    const found = await findBySubject(marker);
    expect(found).toHaveLength(1);
    created.push(...found.map((m) => m.ID));

    const message = await mailpit<MailpitMessage>(`/message/${found[0]!.ID}`);
    expect(message.Subject).toBe(email.subject);
    expect(message.From).toMatchObject({
      Address: 'tickets@theatrebuddy.local',
      Name: 'Theatre Buddy',
    });
    expect(message.To.map((t) => t.Address)).toEqual(['asha@example.com']);
    expect(message.Text).toContain('Booking reference: TB7K3M9Q');
    expect(message.Text).toContain('₹1,917.50');
    expect(message.HTML).toContain('Hi &lt;b&gt;Asha&lt;/b&gt;,');
    expect(message.HTML).toContain('Galaxy &lt;Cinemas&gt;, Audi 3');
    expect(message.HTML).not.toContain('<b>Asha</b>');

    // QR codes arrive as inline PNG parts referenced from the HTML by Content-ID.
    expect(message.Inline.map((p) => [p.FileName, p.ContentType, p.ContentID])).toEqual([
      ['ticket-G9.png', 'image/png', 'ticket-1@theatrebuddy'],
      ['ticket-G10.png', 'image/png', 'ticket-2@theatrebuddy'],
    ]);
    expect(message.Attachments).toEqual([]);
    expect(message.HTML).toContain('src="cid:ticket-1@theatrebuddy"');

    // The attached image is byte-identical to the PNG we rendered.
    const part = await fetch(
      `${MAILPIT_API}/message/${found[0]!.ID}/part/${message.Inline[0]!.PartID}`,
    );
    expect(Buffer.from(await part.arrayBuffer())).toEqual(email.attachments[0]!.content);

    const headers = await mailpit<Record<string, string[]>>(`/message/${found[0]!.ID}/headers`);
    expect(headers['X-Theatre-Buddy-Booking']).toEqual(['TB7K3M9Q']);
  });
});
