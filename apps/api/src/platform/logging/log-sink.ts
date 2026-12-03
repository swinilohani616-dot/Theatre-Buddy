/**
 * The logging surface background code needs: satisfied by a pino logger (worker) and by
 * `nestLogSink` (API). Structured fields first, message second, as in pino.
 */
export interface LogSink {
  info(fields: object, message?: string): void;
  warn(fields: object, message?: string): void;
  error(fields: object, message?: string): void;
}

/** Adapts a Nest `Logger` (backed by nestjs-pino in the API) to a LogSink. */
export function nestLogSink(logger: {
  log(message: unknown): void;
  warn(message: unknown): void;
  error(message: unknown): void;
}): LogSink {
  return {
    info: (fields, message) => logger.log({ ...fields, msg: message }),
    warn: (fields, message) => logger.warn({ ...fields, msg: message }),
    error: (fields, message) => logger.error({ ...fields, msg: message }),
  };
}
