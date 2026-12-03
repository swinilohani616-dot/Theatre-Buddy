import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { UserRole } from '@theatre-buddy/contracts';
import type { Request } from 'express';
import { DomainError } from '../http/domain-error.js';
import type { AuthUser } from './token.service.js';

export const IS_PUBLIC = 'auth:isPublic';
export const ROLES = 'auth:roles';
export const RATE_LIMITS = 'auth:rateLimits';

/**
 * Every route requires a signed-in user unless marked @Public(). Secure by default:
 * forgetting a decorator fails closed, not open.
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restricts a route to the given roles (checked after authentication). */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

export interface RateLimitRule {
  /** Name of the bucket, e.g. "login". */
  name: string;
  limit: number;
  windowMs: number;
  /** What a bucket is keyed by. `ip+email` uses the `email` field of the JSON body. */
  by: 'ip' | 'ip+email';
}

/** Applies one or more fixed-window rate limits to a route. */
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RATE_LIMITS, rules);

export type RequestWithUser = Request & { user?: AuthUser };

/** The signed-in user. Use only on routes that are not @Public(). */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const user = ctx.switchToHttp().getRequest<RequestWithUser>().user;
  if (!user) throw new DomainError('UNAUTHENTICATED');
  return user;
});
