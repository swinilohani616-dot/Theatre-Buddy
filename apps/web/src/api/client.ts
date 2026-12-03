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

  constructor(init: {
    code: ErrorCode | ClientErrorCode;
    message: string;
    status?: number;
    requestId?: string;
    fields?: FieldError[];
    cause?: unknown;
  }) {
    super(init.message, { cause: init.cause });
    this.name = 'ApiError';
    this.code = init.code;
    this.status = init.status;
    this.requestId = init.requestId;
    this.fields = init.fields ?? [];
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

/**
 * Fetches JSON and validates it against a contract schema. Responses that do not
 * match the contract are treated as errors rather than trusted.
 */
export async function apiRequest<TSchema extends z.ZodType>(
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
