import {
  PROBLEM_CONTENT_TYPE,
  problemSchema,
  type ErrorCode,
  type FieldError,
} from '@theatre-buddy/contracts';
import type { z } from 'zod';

/** Client-side failure codes, in addition to the server's ErrorCode catalog. */
export type ClientErrorCode = 'NETWORK_ERROR' | 'INVALID_RESPONSE';

/**
 * Every failed API call rejects with an ApiError, so UI code handles one shape.
 * `code` is the stable server code (or a client code); `requestId` lets support
 * find the matching server log line.
 */
export class ApiError extends Error {
  readonly code: ErrorCode | ClientErrorCode;
  readonly status: number | undefined;
  readonly requestId: string | undefined;
  readonly fields: FieldError[];
  /** The problem's `meta` (e.g. `unavailableSeatIds` on SEAT_UNAVAILABLE). */
  readonly meta: Record<string, unknown>;

  constructor(init: {
    code: ErrorCode | ClientErrorCode;
    message: string;
    status?: number;
    requestId?: string;
    fields?: FieldError[];
    meta?: Record<string, unknown>;
    cause?: unknown;
  }) {
    super(init.message, { cause: init.cause });
    this.name = 'ApiError';
    this.code = init.code;
    this.status = init.status;
    this.requestId = init.requestId;
    this.fields = init.fields ?? [];
    this.meta = init.meta ?? {};
  }
}

async function errorFromResponse(response: Response): Promise<ApiError> {
  const requestId = response.headers.get('x-request-id') ?? undefined;
  const isProblem = response.headers.get('content-type')?.startsWith(PROBLEM_CONTENT_TYPE);
  if (isProblem) {
    const parsed = problemSchema.safeParse(await response.json().catch(() => undefined));
    if (parsed.success) {
      const problem = parsed.data;
      return new ApiError({
        code: problem.code as ErrorCode,
        message: problem.detail ?? problem.title,
        status: problem.status,
        requestId: problem.requestId ?? requestId,
        fields: problem.fields ?? [],
        meta: problem.meta ?? {},
      });
    }
  }
  return new ApiError({
    code: 'INVALID_RESPONSE',
    message: `Unexpected ${response.status} response from the server`,
    status: response.status,
    ...(requestId !== undefined && { requestId }),
  });
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** HTTP statuses (besides 2xx) whose body should be parsed with `schema` instead of rejected. */
  acceptStatuses?: number[];
}

/** One HTTP attempt: fetch, map errors, validate the body against the contract. */
async function send<TSchema extends z.ZodType>(
  path: string,
  schema: TSchema,
  options: RequestOptions = {},
): Promise<z.infer<TSchema>> {
  const { body, acceptStatuses = [], headers, ...init } = options;
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError({
      code: 'NETWORK_ERROR',
      message: 'Could not reach Theatre Buddy. Check your connection and try again.',
      cause,
    });
  }

  if (!response.ok && !acceptStatuses.includes(response.status)) {
    throw await errorFromResponse(response);
  }

  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) {
    throw new ApiError({
      code: 'INVALID_RESPONSE',
      message: 'The server sent a response this version of the app does not understand.',
      status: response.status,
      cause: parsed.error,
    });
  }
  return parsed.data;
}

/**
 * Authentication hooks, registered by the session module (src/auth/session.ts) so this
 * module does not import it (which would create an import cycle).
 */
export interface AuthHooks {
  getAccessToken(): string | null;
  /** Obtains a new access token; resolves false when the user is no longer signed in. */
  refresh(): Promise<boolean>;
}

let authHooks: AuthHooks | undefined;

export function configureAuth(hooks: AuthHooks | undefined): void {
  authHooks = hooks;
}

/**
 * Fetches JSON and validates it against a contract schema. Responses that do not
 * match the contract are treated as errors rather than trusted.
 *
 * When signed in, the access token is attached. If it has expired, the session is
 * refreshed once and the request retried, so callers never see TOKEN_EXPIRED.
 */
export async function apiRequest<TSchema extends z.ZodType>(
  path: string,
  schema: TSchema,
  options: RequestOptions = {},
): Promise<z.infer<TSchema>> {
  const attempt = (token: string | null) =>
    send(path, schema, {
      ...options,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...options.headers },
    });

  try {
    return await attempt(authHooks?.getAccessToken() ?? null);
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.code === 'TOKEN_EXPIRED' &&
      authHooks &&
      (await authHooks.refresh())
    ) {
      return attempt(authHooks.getAccessToken());
    }
    throw error;
  }
}

/**
 * Fetches a binary resource (for example a ticket QR image) with the same authentication and
 * one-time token refresh as `apiRequest`. Images behind authentication cannot be loaded with a
 * bare `<img src>`, because the browser would not send the access token.
 */
export async function apiBlob(path: string, options: { signal?: AbortSignal } = {}): Promise<Blob> {
  const attempt = async (token: string | null): Promise<Blob> => {
    let response: Response;
    try {
      response = await fetch(path, {
        ...(options.signal && { signal: options.signal }),
        headers: { ...(token && { Authorization: `Bearer ${token}` }) },
      });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
      throw new ApiError({
        code: 'NETWORK_ERROR',
        message: 'Could not reach Theatre Buddy. Check your connection and try again.',
        cause,
      });
    }
    if (!response.ok) throw await errorFromResponse(response);
    return response.blob();
  };
  try {
    return await attempt(authHooks?.getAccessToken() ?? null);
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.code === 'TOKEN_EXPIRED' &&
      authHooks &&
      (await authHooks.refresh())
    ) {
      return attempt(authHooks.getAccessToken());
    }
    throw error;
  }
}
