import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DomainError } from '../http/domain-error.js';
import { AccountStatusService } from './account-status.service.js';
import { IS_PUBLIC, type RequestWithUser } from './decorators.js';
import { TokenService } from './token.service.js';

function bearerToken(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}

/**
 * Global guard. Verifies the Bearer access token and attaches `request.user`.
 * On @Public() routes a valid token is still attached (so public pages can personalise),
 * but a missing or invalid one is ignored.
 *
 * A valid signature is not enough: the account must still be active, and its current role
 * (not the one in the token) is used (see AccountStatusService).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly accounts: AccountStatusService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const token = bearerToken(request.headers.authorization);

    if (!token) {
      if (isPublic) return true;
      throw new DomainError('UNAUTHENTICATED');
    }
    try {
      request.user = await this.accounts.resolve(await this.tokens.verifyAccessToken(token));
    } catch (error) {
      if (isPublic) return true;
      throw error;
    }
    return true;
  }
}
