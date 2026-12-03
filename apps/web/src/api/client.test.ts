import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, apiRequest } from './client';

function respond(body: unknown, init: ResponseInit & { contentType?: string } = {}) {
  const { contentType = 'application/json', ...rest } = init;
  return new Response(JSON.stringify(body), {
    ...rest,
    headers: { 'content-type': contentType, ...(rest.headers as Record<string, string>) },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('apiRequest', () => {
  const schema = z.object({ name: z.string() });

  it('returns data validated against the schema', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond({ name: 'Audi 3' })));
    await expect(apiRequest('/api/v1/x', schema)).resolves.toEqual({ name: 'Audi 3' });
  });

  it('turns problem+json into an ApiError with code, status, request ID and fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        respond(
          {
            type: 'https://theatrebuddy.app/errors/validation-failed',
            title: 'The request is not valid',
            status: 400,
            code: 'VALIDATION_FAILED',
            requestId: 'req-7',
            fields: [{ path: 'email', message: 'Invalid email' }],
          },
          { status: 400, contentType: 'application/problem+json' },
        ),
      ),
    );
    const error = await apiRequest('/api/v1/x', schema).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 400,
      requestId: 'req-7',
      fields: [{ path: 'email', message: 'Invalid email' }],
      message: 'The request is not valid',
    });
  });

  it('reports network failures as NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(apiRequest('/x', schema)).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });

  it('rejects responses that do not match the contract', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond({ name: 42 })));
    await expect(apiRequest('/x', schema)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('treats non-problem error bodies as INVALID_RESPONSE, keeping the request ID header', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html>Bad gateway</html>', {
          status: 502,
          headers: { 'content-type': 'text/html', 'x-request-id': 'edge-1' },
        }),
      ),
    );
    await expect(apiRequest('/x', schema)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      status: 502,
      requestId: 'edge-1',
    });
  });

  it('parses accepted non-2xx statuses with the schema', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond({ name: 'down' }, { status: 503 })));
    await expect(apiRequest('/x', schema, { acceptStatuses: [503] })).resolves.toEqual({
      name: 'down',
    });
  });

  it('sends JSON bodies with the right content type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond({ name: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);
    await apiRequest('/x', schema, { method: 'POST', body: { a: 1 } });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.body).toBe('{"a":1}');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });
});
