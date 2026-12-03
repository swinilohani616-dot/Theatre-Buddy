import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  formatShowTime,
  renderBookingConfirmationEmail,
  sanitizeHeaderText,
  type BookingConfirmationInput,
} from './booking-confirmation-email.js';

const BASE: BookingConfirmationInput = {
  customerName: 'Asha',
  bookingRef: 'TB7K3M9Q',
  eventTitle: 'The Long Night',
  venueName: 'Galaxy Cinemas',
  venueAddress: '12 MG Road, Bengaluru',
  hallName: 'Audi 3',
  startsAt: new Date('2026-12-20T14:30:00Z'),
  timezone: 'Asia/Kolkata',
  seats: [
    { label: 'G9', category: 'Premium' },
    { label: 'G10', category: 'Premium' },
  ],
  total: { amountMinor: 191750, currency: 'INR' },
  tickets: [
    { seatLabel: 'G9', token: 'v1.payload-one.signature' },
    { seatLabel: 'G10', token: 'v1.payload-two.signature' },
  ],
  bookingUrl: 'https://theatrebuddy.app/bookings/abc',
};

const HOSTILE = '<script>alert("x")</script> & \'quotes\'';

describe('escaping helpers', () => {
  it('escapes the five HTML-significant characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    );
  });

  it('strips control characters from header text and caps its length', () => {
    expect(sanitizeHeaderText('Booked\r\nBcc: victim@example.com')).toBe(
      'Booked Bcc: victim@example.com',
    );
    expect(sanitizeHeaderText('x'.repeat(200), 10)).toBe('xxxxxxxxx…');
  });

  it('formats show times in the theatre time zone', () => {
    // 14:30 UTC is 8:00 pm in Kolkata
    expect(formatShowTime(BASE.startsAt, 'Asia/Kolkata')).toMatch(
      /^Sun, 20 Dec,? 2026, 8:00\s?pm$/i,
    );
  });
});

describe('renderBookingConfirmationEmail', () => {
  it('uses plain-language copy with every booking detail (docs/11 §9)', async () => {
    const email = await renderBookingConfirmationEmail(BASE);
    expect(email.subject).toMatch(/^Booked: The Long Night, Sun, 20 Dec,? 2026, 8:00\s?pm$/i);
    for (const part of [email.html, email.text]) {
      expect(part).toContain('Hi Asha,');
      expect(part).toContain('Booked: The Long Night');
      expect(part).toContain('Galaxy Cinemas, Audi 3');
      expect(part).toContain('12 MG Road, Bengaluru');
      expect(part).toContain('G9 (Premium), G10 (Premium)');
      expect(part).toContain('₹1,917.50');
      expect(part).toContain('TB7K3M9Q');
      expect(part).toContain(
        'Show the QR code for each seat at the entrance. Each code works once.',
      );
      expect(part).toContain('https://theatrebuddy.app/bookings/abc');
      // Customer-facing words: "Theatre" and "Show time", never "venue" or "hold".
      expect(part).not.toMatch(/venue|hold/i);
    }
    expect(email.text).not.toContain('<');
  });

  it('attaches one PNG QR per ticket, referenced inline by Content-ID', async () => {
    const email = await renderBookingConfirmationEmail(BASE);
    expect(email.attachments).toHaveLength(2);
    expect(email.attachments.map((a) => [a.filename, a.contentType, a.cid])).toEqual([
      ['ticket-G9.png', 'image/png', 'ticket-1@theatrebuddy'],
      ['ticket-G10.png', 'image/png', 'ticket-2@theatrebuddy'],
    ]);
    for (const attachment of email.attachments) {
      expect(attachment.content.subarray(1, 4).toString()).toBe('PNG');
      expect(email.html).toContain(`src="cid:${attachment.cid}"`);
    }
    expect(email.html).toContain('alt="QR code for seat G9"');
    expect(email.html).not.toContain('<svg');
  });

  it('escapes every user- and admin-entered value', async () => {
    const email = await renderBookingConfirmationEmail({
      ...BASE,
      customerName: HOSTILE,
      eventTitle: HOSTILE,
      venueName: HOSTILE,
      venueAddress: HOSTILE,
      hallName: HOSTILE,
      seats: [{ label: '<b>G9</b>', category: HOSTILE }],
      tickets: [{ seatLabel: '"><img src=x onerror=alert(1)>', token: 'v1.a.b' }],
      bookingRef: '<i>REF</i>',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<b>G9</b>');
    expect(email.html).not.toContain('<i>REF</i>');
    expect(email.html).not.toContain('"><img src=x');
    expect(email.html).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;quotes&#39;',
    );
    // Only our own tags remain: count <img> tags (one per ticket).
    expect(email.html.match(/<img /g)).toHaveLength(1);
    // Attachment filenames are reduced to safe characters.
    expect(email.attachments[0]?.filename).toBe('ticket-imgsrcxonerroralert1.png');
    // The subject is plain text (not HTML) but has no line breaks.
    expect(email.subject).not.toMatch(/[\r\n]/);
  });

  it('drops links that are not http(s)', async () => {
    for (const bookingUrl of ['javascript:alert(1)', 'data:text/html,hi', 'not a url', null]) {
      const email = await renderBookingConfirmationEmail({ ...BASE, bookingUrl });
      expect(email.html).not.toContain('View your booking');
      expect(email.text).not.toContain('View your booking');
      expect(email.html).not.toContain('javascript:');
    }
  });

  it('escapes characters inside an allowed link', async () => {
    const email = await renderBookingConfirmationEmail({
      ...BASE,
      bookingUrl: 'https://theatrebuddy.app/b?x="><script>',
    });
    expect(email.html).not.toContain('"><script>');
  });

  it('greets without a name', async () => {
    const email = await renderBookingConfirmationEmail({ ...BASE, customerName: null });
    expect(email.text.startsWith('Hi,\n')).toBe(true);
  });
});
