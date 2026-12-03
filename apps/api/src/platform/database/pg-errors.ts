/** SQLSTATE codes we translate into domain errors. */
export const PG = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  EXCLUSION_VIOLATION: '23P01',
} as const;

interface PgErrorLike {
  code: string;
  constraint?: string;
}

/** Drizzle wraps driver errors (`DrizzleQueryError.cause`); walk the cause chain to the pg error. */
export function findPgError(error: unknown): PgErrorLike | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === 'object' && current !== null) {
      const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
      if (typeof candidate.code === 'string' && /^[0-9A-Z]{5}$/.test(candidate.code)) {
        return {
          code: candidate.code,
          ...(typeof candidate.constraint === 'string' && { constraint: candidate.constraint }),
        };
      }
      current = candidate.cause;
    } else {
      return undefined;
    }
  }
  return undefined;
}

/** True when `error` is the given SQLSTATE, optionally for a specific constraint name. */
export function isPgError(error: unknown, code: string, constraint?: string): boolean {
  const pgError = findPgError(error);
  return (
    pgError !== undefined &&
    pgError.code === code &&
    (constraint === undefined || pgError.constraint === constraint)
  );
}
