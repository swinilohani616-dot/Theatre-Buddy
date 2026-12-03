import { HttpException } from '@nestjs/common';
import {
  ERROR_CATALOG,
  errorCodeForStatus,
  problemTypeFor,
  type ErrorCode,
  type FieldError,
  type Problem,
} from '@theatre-buddy/contracts';
import { ZodError } from 'zod';
import { DomainError } from './domain-error.js';

export interface ProblemResult {
  problem: Problem;
  /** True when the error is unexpected and must be logged with its stack trace. */
  unexpected: boolean;
}

function build(code: ErrorCode, status: number, extra: Partial<Problem> = {}): Problem {
  return {
    type: problemTypeFor(code),
    title: ERROR_CATALOG[code].title,
    status,
    code,
    ...extra,
  };
}

export function zodIssuesToFields(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));
}

/**
 * Errors thrown by Express middleware (e.g. the JSON body parser) are `http-errors`
 * objects: they carry a numeric `status` and `expose: true` when the message is safe.
 */
function isExposedHttpError(error: unknown): error is { status: number; message: string } {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { status?: unknown; expose?: unknown };
  return (
    typeof candidate.status === 'number' &&
    candidate.status >= 400 &&
    candidate.status < 500 &&
    candidate.expose === true
  );
}

/**
 * Converts any thrown value into an RFC 9457 problem. Pure, so it is unit tested
 * without an HTTP server. Unexpected errors never leak messages or stack traces.
 */
export function toProblem(error: unknown, requestId: string | undefined): ProblemResult {
  const withId = (problem: Problem): Problem =>
    requestId === undefined ? problem : { ...problem, requestId };

  if (error instanceof DomainError) {
    return {
      unexpected: false,
      problem: withId(
        build(error.code, error.status, {
          ...(error.detail !== undefined && { detail: error.detail }),
          ...(error.fields !== undefined && { fields: error.fields }),
          ...(error.meta !== undefined && { meta: error.meta }),
        }),
      ),
    };
  }

  if (error instanceof ZodError) {
    return {
      unexpected: false,
      problem: withId(build('VALIDATION_FAILED', 400, { fields: zodIssuesToFields(error) })),
    };
  }

  if (error instanceof HttpException) {
    const status = error.getStatus();
    const code = errorCodeForStatus(status);
    const unexpected = status >= 500;
    const body = error.getResponse();
    const message =
      typeof body === 'string'
        ? body
        : typeof (body as { message?: unknown }).message === 'string'
          ? (body as { message: string }).message
          : undefined;
    return {
      unexpected,
      problem: withId(build(code, status, !unexpected && message ? { detail: message } : {})),
    };
  }

  if (isExposedHttpError(error)) {
    const code = errorCodeForStatus(error.status);
    return {
      unexpected: false,
      problem: withId(build(code, error.status, { detail: error.message })),
    };
  }

  return { unexpected: true, problem: withId(build('INTERNAL', 500)) };
}
