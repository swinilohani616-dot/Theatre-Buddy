import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { apiRequest } from '../api/client';
import { getAccessToken, getSession, refreshSession, resetSessionForTests } from './session';

const USER = {
  id: 'u1',
  email: 'asha@example.com',
  fullName: 'Asha',
  phone: null,
  role: 'CUSTOMER',
  createdAt: '2026-12-01T00:00:00.000Z',
};

const json = (status: number, body: unknown, contentType = 'application/json') =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': contentType } });
const problem = (status: number, code: string) =>
  json(status, { type: 'x', title: code, status, code }, 'application/problem+json');

beforeEach(() => resetSessionForTests());
afterEach(() => vi.unstubAllGlobals());

describe('refreshSession', () => {
  it('signs in from the refresh cookie, sending the anti-CSRF header', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json(200, { user: USER, accessToken: 'tok-1', expiresIn: 900 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(refreshSession()).resolves.toBe(true);
    expect(getSession()).toEqual({ status: 'authenticated', user: USER });
    expect(getAccessToken()).toBe('tok-1');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/auth/refresh');
    expect((init.headers as Record<string, string>)['X-Requested-With']).toBe('theatre-buddy');
  });

  it('becomes anonymous when there is no valid session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(problem(401, 'REFRESH_INVALID')));
    await expect(refreshSession()).resolves.toBe(false);
    expect(getSession().status).toBe('anonymous');
  });

  it('shares one request between concurrent callers', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json(200, { user: USER, accessToken: 'tok', expiresIn: 900 }));
    vi.stubGlobal('fetch', fetchMock);
    await Promise.all([refreshSession(), refreshSession(), refreshSession()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('apiRequest with an expired access token', () => {
  it('refreshes once and retries with the new token', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        const auth = (init.headers as Record<string, string>).Authorization ?? 'none';
        calls.push(`${url} ${auth}`);
        if (url === '/api/v1/auth/refresh') {
          return Promise.resolve(json(200, { user: USER, accessToken: 'fresh', expiresIn: 900 }));
        }
        return Promise.resolve(
          auth === 'Bearer fresh' ? json(200, { ok: true }) : problem(401, 'TOKEN_EXPIRED'),
        );
      }),
    );
    // Start with a stale token.
    vi.mocked(fetch).mockResolvedValueOnce(
      json(200, { user: USER, accessToken: 'stale', expiresIn: 900 }),
    );
    await refreshSession();
    calls.length = 0;

    await expect(apiRequest('/api/v1/me', z.object({ ok: z.boolean() }))).resolves.toEqual({
      ok: true,
    });
    expect(calls).toEqual([
      '/api/v1/me Bearer stale',
      '/api/v1/auth/refresh Bearer stale',
      '/api/v1/me Bearer fresh',
    ]);
  });

  it('surfaces the error and signs out when the refresh fails too', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url === '/api/v1/auth/refresh'
            ? problem(401, 'SESSION_REVOKED')
            : problem(401, 'TOKEN_EXPIRED'),
        ),
      ),
    );
    await expect(apiRequest('/api/v1/me', z.unknown())).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
    });
    expect(getSession().status).toBe('anonymous');
  });
});
