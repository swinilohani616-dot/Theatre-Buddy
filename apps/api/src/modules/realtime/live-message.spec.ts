import { describe, expect, it } from 'vitest';
import { parseLiveMessage } from './live-message.js';

describe('parseLiveMessage', () => {
  it('accepts known event types', () => {
    expect(
      parseLiveMessage('{"type":"seats.changed","showId":"s","version":1,"changes":[]}'),
    ).toMatchObject({ type: 'seats.changed', version: 1 });
  });

  it('ignores unknown types, malformed JSON and empty payloads', () => {
    expect(parseLiveMessage('{"type":"booking.created"}')).toBeUndefined();
    expect(parseLiveMessage('not json')).toBeUndefined();
    expect(parseLiveMessage(undefined)).toBeUndefined();
  });
});
