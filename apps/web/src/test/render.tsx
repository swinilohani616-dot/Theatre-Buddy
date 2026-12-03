import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { vi } from 'vitest';
import { routes } from '../app/routes';

/** Renders the real route tree at `path`, with a fresh query cache and no retries. */
export function renderRoute(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, router };
}

type Reply =
  | { status?: number; body: unknown }
  | ((request: MockRequest) => { status?: number; body: unknown });

export interface MockRequest {
  method: string;
  path: string;
  search: URLSearchParams;
  body: unknown;
  headers: Record<string, string>;
}

/**
 * Stubs `fetch` with a tiny router keyed by "METHOD /path" (query string ignored for
 * matching but available to handlers). Unmatched requests get a 404 problem, like the API.
 * Returns the list of requests made, for assertions.
 */
export function mockApi(routesTable: Record<string, Reply>) {
  const requests: MockRequest[] = [];
  const fetchMock = vi.fn((input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost');
    const request: MockRequest = {
      method: (init.method ?? 'GET').toUpperCase(),
      path: url.pathname,
      search: url.searchParams,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      headers: (init.headers ?? {}) as Record<string, string>,
    };
    requests.push(request);
    const reply = routesTable[`${request.method} ${request.path}`];
    if (reply === null) return Promise.reject(new TypeError('Failed to fetch'));
    if (!reply) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ type: 'x', title: 'Not found', status: 404, code: 'NOT_FOUND' }),
          {
            status: 404,
            headers: { 'content-type': 'application/problem+json' },
          },
        ),
      );
    }
    const { status = 200, body } = typeof reply === 'function' ? reply(request) : reply;
    if (status === 204) return Promise.resolve(new Response(null, { status }));
    const isProblem = status >= 400 && typeof body === 'object' && body !== null && 'code' in body;
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': isProblem ? 'application/problem+json' : 'application/json' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return requests;
}

export const problem = (status: number, code: string, extra: object = {}) => ({
  status,
  body: { type: `https://theatrebuddy.app/errors/${code}`, title: code, status, code, ...extra },
});

/** Stubs `fetch` for /health/ready only. Pass `null` to simulate the API being unreachable. */
export function stubReadiness(response: { status: number; body: unknown } | null) {
  const fetchMock = vi.fn(() =>
    response === null
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve(
          new Response(JSON.stringify(response.body), {
            status: response.status,
            headers: { 'content-type': 'application/json' },
          }),
        ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export const READY = {
  status: 200,
  body: { status: 'ok', checks: { database: { status: 'up', latencyMs: 4 } } },
};
export const UNAVAILABLE = {
  status: 503,
  body: {
    status: 'unavailable',
    checks: { database: { status: 'down', error: 'connection failed' } },
  },
};
