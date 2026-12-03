import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  type AuthResponse,
  loginSchema,
  type LoginRequest,
  registerSchema,
  type RegisterRequest,
} from '@theatre-buddy/contracts';
import type { Request, Response } from 'express';
import { Public, RateLimit } from '../../platform/auth/decorators.js';
import { TokenService } from '../../platform/auth/token.service.js';
import type { AppConfig } from '../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../platform/config/config.module.js';
import { DomainError } from '../../platform/http/domain-error.js';
import { ZodValidationPipe } from '../../platform/http/zod-validation.pipe.js';
import { AuthService, type AuthResult } from './auth.service.js';
import {
  assertCsrfHeader,
  clearRefreshCookie,
  readCookie,
  REFRESH_COOKIE,
  setRefreshCookie,
} from './refresh-cookie.js';
import type { ClientMeta } from './sessions.repository.js';
import { toUserDto } from './users.repository.js';

const MINUTE = 60_000;

function clientMeta(request: Request): ClientMeta {
  return { userAgent: request.headers['user-agent'], ip: request.ip };
}

/** docs/04 §3. Responses carry the access token in JSON and the refresh token in a cookie. */
@Controller('auth')
@Public()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('register')
  @RateLimit({ name: 'register', limit: 5, windowMs: 10 * MINUTE, by: 'ip' })
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    return this.respond(await this.auth.register(body, clientMeta(request)), response);
  }

  @Post('login')
  @HttpCode(200)
  @RateLimit(
    { name: 'login-account', limit: 10, windowMs: 5 * MINUTE, by: 'ip+email' },
    { name: 'login-ip', limit: 30, windowMs: 5 * MINUTE, by: 'ip' },
  )
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    return this.respond(await this.auth.login(body, clientMeta(request)), response);
  }

  @Post('refresh')
  @HttpCode(200)
  @RateLimit({ name: 'refresh', limit: 60, windowMs: 5 * MINUTE, by: 'ip' })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    assertCsrfHeader(request);
    const token = readCookie(request, REFRESH_COOKIE);
    if (!token) throw new DomainError('REFRESH_INVALID', { detail: 'No session cookie was sent.' });
    try {
      return this.respond(await this.auth.refresh(token, clientMeta(request)), response);
    } catch (error) {
      // A dead cookie is useless to the browser; remove it so the client stops retrying.
      clearRefreshCookie(response, this.config.auth.cookieSecure);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    assertCsrfHeader(request);
    await this.auth.logout(readCookie(request, REFRESH_COOKIE));
    clearRefreshCookie(response, this.config.auth.cookieSecure);
  }

  private respond(result: AuthResult, response: Response): AuthResponse {
    setRefreshCookie(
      response,
      result.refreshToken,
      result.refreshExpiresAt,
      this.config.auth.cookieSecure,
    );
    response.setHeader('Cache-Control', 'no-store');
    return {
      user: toUserDto(result.user),
      accessToken: result.accessToken,
      expiresIn: this.tokens.accessTokenTtlSeconds,
    };
  }
}
