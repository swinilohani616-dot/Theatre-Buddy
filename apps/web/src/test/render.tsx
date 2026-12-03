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
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

/** Stubs `fetch` for /health/ready. Pass `null` to simulate the API being unreachable. */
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
