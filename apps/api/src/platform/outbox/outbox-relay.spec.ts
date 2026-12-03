import { describe, expect, it } from 'vitest';
import { liveMessageFor, NOTIFY_PAYLOAD_LIMIT } from './outbox-relay.js';

describe('liveMessageFor', () => {
  it('sends small payloads whole, tagged with the event type', () => {
    const message = JSON.parse(
      liveMessageFor('seats.changed', { showId: 's', version: 3, changes: [['x', 'H']] }),
    ) as unknown;
    expect(message).toEqual({
      type: 'seats.changed',
      showId: 's',
      version: 3,
      changes: [['x', 'H']],
    });
  });

  it('reduces payloads over the NOTIFY limit to identifying fields', () => {
    const changes = Array.from({ length: 500 }, (_, i) => [`seat-${i}-xxxxxxxxxxxxxxxxxxxx`, 'H']);
    const message = liveMessageFor('seats.changed', { showId: 's', version: 9, changes });
    expect(Buffer.byteLength(message)).toBeLessThan(NOTIFY_PAYLOAD_LIMIT);
    expect(JSON.parse(message)).toEqual({
      type: 'seats.changed',
      truncated: true,
      showId: 's',
      version: 9,
    });
  });
});
