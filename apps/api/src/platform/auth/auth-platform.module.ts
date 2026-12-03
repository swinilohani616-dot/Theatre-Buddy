import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccountStatusService } from './account-status.service.js';
import { AuthGuard } from './auth.guard.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { RolesGuard } from './roles.guard.js';
import { TokenService } from './token.service.js';

/**
 * Registers the global guards in a fixed order: rate limit first (cheap, blocks abuse
 * before any token work), then authentication, then role checks.
 */
@Global()
@Module({
  providers: [
    TokenService,
    AccountStatusService,
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [TokenService, AccountStatusService],
})
export class AuthPlatformModule {}
