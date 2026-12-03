/**
 * Shared HTTP plumbing for the catalog importers: a generic User-Agent (no personal details),
 * a hard timeout, and Zod validation of every response body.
 */
import type { z } from 'zod';

export const CATALOG_USER_AGENT = 'theatre-buddy-catalog-importer/1.0';
export const DEFAULT_TIMEOUT_MS = 30_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class CatalogHttpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'CatalogHttpError';
  }
}

export async function fetchJson<T extends z.ZodType>(
  fetchFn: FetchLike,
  url: string,
  schema: T,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<z.infer<T>> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, headers, ...rest } = init;
  let response: Response;
  try {
    response = await fetchFn(url, {
      ...rest,
      headers: { 'User-Agent': CATALOG_USER_AGENT, Accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CatalogHttpError(`Request to ${new URL(url).host} failed: ${reason}`);
  }
  if (!response.ok) {
    throw new CatalogHttpError(
      `${new URL(url).host} answered ${response.status} ${response.statusText}`.trim(),
      response.status,
    );
  }
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) {
    throw new CatalogHttpError(
      `Unexpected response from ${new URL(url).host}: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
    );
  }
  return parsed.data;
}
