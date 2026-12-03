import { ERROR_CATALOG, type ErrorCode, type FieldError } from '@theatre-buddy/contracts';

export interface DomainErrorOptions {
  /** Human-readable explanation specific to this occurrence. Safe to show to users. */
  detail?: string;
  /** Machine-readable extra data, e.g. `{ unavailableSeatIds: [...] }`. */
  meta?: Record<string, unknown>;
  fields?: FieldError[];
  cause?: unknown;
}

/**
 * Base class for every expected business error. Domain and application code throws
 * these; it never throws framework HTTP exceptions. The ProblemDetailsFilter maps
 * them to problem+json responses using the status in ERROR_CATALOG.
 */
export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly detail: string | undefined;
  readonly meta: Record<string, unknown> | undefined;
  readonly fields: FieldError[] | undefined;

  constructor(code: ErrorCode, options: DomainErrorOptions = {}) {
    super(options.detail ?? ERROR_CATALOG[code].title, { cause: options.cause });
    this.name = 'DomainError';
    this.code = code;
    this.status = ERROR_CATALOG[code].status;
    this.detail = options.detail;
    this.meta = options.meta;
    this.fields = options.fields;
  }
}
