import { Catch, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { PROBLEM_CONTENT_TYPE } from '@theatre-buddy/contracts';
import type { Request, Response } from 'express';
import { resolveRequestId } from '../logging/logger-options.js';
import { toProblem } from './to-problem.js';

/**
 * Global exception filter: every error leaving a controller becomes
 * `application/problem+json` (docs/04 §2). Unexpected errors are logged with
 * their stack trace and the request ID; the client only sees a generic 500.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: unknown }>();
    const response = http.getResponse<Response>();
    // Errors raised before the request logger runs (e.g. malformed JSON rejected by the
    // body parser) have no ID yet. Assign one so the response is still traceable, and log
    // the error here because the request logger never saw this request.
    const assignedId =
      typeof request.id === 'string' || typeof request.id === 'number'
        ? String(request.id)
        : undefined;
    const loggedByRequestLogger = assignedId !== undefined;
    const requestId = assignedId ?? resolveRequestId(request, response);

    const { problem, unexpected } = toProblem(error, requestId);

    if (unexpected) {
      this.logger.error({ err: error, requestId }, 'Unhandled error');
    } else if (!loggedByRequestLogger) {
      this.logger.warn(
        { requestId, method: request.method, url: request.originalUrl, code: problem.code },
        'Request rejected before routing',
      );
    }

    if (response.headersSent) {
      // A streaming response already started; the only safe option is to end it.
      response.end();
      return;
    }
    response.status(problem.status).type(PROBLEM_CONTENT_TYPE).json(problem);
  }
}
