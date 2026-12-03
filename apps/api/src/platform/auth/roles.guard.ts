import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@theatre-buddy/contracts';
import { DomainError } from '../http/domain-error.js';
import { ROLES, type RequestWithUser } from './decorators.js';

/** Global guard enforcing @Roles(). Runs after AuthGuard. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;
    const user = context.switchToHttp().getRequest<RequestWithUser>().user;
    if (!user) throw new DomainError('UNAUTHENTICATED');
    if (!roles.includes(user.role)) throw new DomainError('FORBIDDEN');
    return true;
  }
}
