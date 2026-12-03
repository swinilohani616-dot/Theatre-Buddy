import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { AppConfig } from '../config/config.schema.js';
import { APP_CONFIG } from '../config/config.module.js';
import { DomainError } from '../http/domain-error.js';
import { RATE_LIMITS, type RateLimitRule } from './decorators.js';
import { RateLimiter } from './rate-limiter.js';

function emailFromBody(request: Request): string {
  const body: unknown = request.body;
  if (typeof body === 'object' && body !== null && 'email' in body) {
    const email = body.email;
    if (typeof email === 'string') return email.trim().toLowerCase().slice(0, 254);
  }
  return '';
}

/** Global guard enforcing @RateLimit() rules. Responds 429 with a Retry-After header. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly limiter = new RateLimiter();

  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.config.rateLimit.enabled || context.getType() !== 'http') return true;
    const rules = this.reflector.get<RateLimitRule[] | undefined>(
      RATE_LIMITS,
      context.getHandler(),
    );
    if (!rules) return true;

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const ip = request.ip ?? 'unknown';

    for (const rule of rules) {
      const key =
        rule.by === 'ip' ? `${rule.name}|${ip}` : `${rule.name}|${ip}|${emailFromBody(request)}`;
      const result = this.limiter.hit(key, rule.limit, rule.windowMs);
      if (!result.allowed) {
        http.getResponse<Response>().setHeader('Retry-After', String(result.retryAfterSeconds));
        throw new DomainError('RATE_LIMITED', {
          detail: `Too many attempts. Try again in ${result.retryAfterSeconds} seconds.`,
          meta: { retryAfterSeconds: result.retryAfterSeconds },
        });
      }
    }
    return true;
  }
}
