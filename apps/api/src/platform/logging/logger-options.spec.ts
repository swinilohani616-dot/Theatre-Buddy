import type { IncomingMessage, ServerResponse } from 'node:http';
import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { REDACT_PATHS, resolveRequestId } from './logger-options.js';

function fakeRes() {
  const headers: Record<string, string> = {};
  const res = {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
  } as unknown as ServerResponse;
  return { res, headers };
}

function fakeReq(headers: Record<string, string>): IncomingMessage {
  return { headers } as unknown as IncomingMessage;
}

describe('resolveRequestId', () => {
  it('reuses a safe incoming x-request-id and echoes it back', () => {
    const { res, headers } = fakeRes();
    const id = resolveRequestId(fakeReq({ 'x-request-id': 'abc-123' }), res);
    expect(id).toBe('abc-123');
    expect(headers['x-request-id']).toBe('abc-123');
  });

  it('replaces unsafe or missing IDs with a generated UUID', () => {
    for (const header of [undefined, 'has spaces', 'x'.repeat(65), '<script>']) {
      const { res, headers } = fakeRes();
      const id = resolveRequestId(
        fakeReq(header === undefined ? {} : { 'x-request-id': header }),
        res,
      );
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(headers['x-request-id']).toBe(id);
    }
  });
});

describe('log redaction', () => {
  it('removes credentials and personal data from log lines', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const logger = pino({ redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, sink);

    logger.info({
      req: { headers: { authorization: 'Bearer secret-token', cookie: 'rt=abc' } },
      user: { email: 'asha@example.com', password: 'hunter2', name: 'Asha' },
    });

    const output = lines.join('');
    for (const secret of ['secret-token', 'rt=abc', 'asha@example.com', 'hunter2']) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('Asha');
    expect(output).toContain('[redacted]');
  });
});
