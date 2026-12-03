import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Res,
} from '@nestjs/common';
import {
  createHoldRequestSchema,
  idempotencyKeySchema,
  replaceHoldSeatsRequestSchema,
  type CreateHoldRequest,
  type Hold,
  type MyHoldResponse,
  type ReplaceHoldSeatsRequest,
} from '@theatre-buddy/contracts';
import type { Response } from 'express';
import type pg from 'pg';
import { CurrentUser, RateLimit, Roles } from '../../../platform/auth/decorators.js';
import { RateLimiter } from '../../../platform/auth/rate-limiter.js';
import type { AuthUser } from '../../../platform/auth/token.service.js';
import type { AppConfig } from '../../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../../platform/config/config.module.js';
import { DB_POOL } from '../../../platform/database/database.module.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { createHold } from '../application/create-hold.js';
import { extendHold } from '../application/extend-hold.js';
import { findMyHold, getHold } from '../application/get-hold.js';
import { releaseHold } from '../application/release-hold.js';
import { replaceHoldSeats } from '../application/replace-hold-seats.js';
import { findInvariantViolations, type InvariantViolation } from '../jobs/invariant-checker.job.js';

/** docs/04 §1: holds are limited to 10 per minute per owner. */
const OWNER_HOLD_LIMIT = { limit: 10, windowMs: 60_000 };

/**
 * Seat holds (docs/04 §7). Every route requires a signed-in user (guest checkout is off,
 * D3). Hold responses are never cached: they carry a countdown.
 */
@Controller()
export class HoldsController {
  /** Per-owner limit. The global guard runs before authentication, so it can only key by IP. */
  private readonly ownerLimiter = new RateLimiter();

  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('shows/:showId/holds')
  @RateLimit({ name: 'holds', limit: 60, windowMs: 60_000, by: 'ip' })
  async create(
    @CurrentUser() user: AuthUser,
    @Param('showId', UuidParamPipe) showId: string,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Body(new ZodValidationPipe(createHoldRequestSchema)) body: CreateHoldRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Hold> {
    if (rawKey === undefined || rawKey === '') {
      throw new DomainError('IDEMPOTENCY_KEY_REQUIRED', {
        detail: 'Send an Idempotency-Key header (a new UUID for each reservation attempt).',
      });
    }
    const key = idempotencyKeySchema.safeParse(rawKey);
    if (!key.success) {
      throw new DomainError('VALIDATION_FAILED', {
        fields: [{ path: 'Idempotency-Key', message: key.error.issues[0]!.message }],
      });
    }
    this.limitOwner(user.id, res);
    const result = await createHold(this.pool, {
      showId,
      userId: user.id,
      seatIds: body.seatIds,
      idempotencyKey: key.data,
    });
    res.status(result.status);
    res.setHeader('Cache-Control', 'no-store');
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.hold;
  }

  @Get('shows/:showId/my-hold')
  async mine(
    @CurrentUser() user: AuthUser,
    @Param('showId', UuidParamPipe) showId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MyHoldResponse> {
    res.setHeader('Cache-Control', 'no-store');
    return { hold: await findMyHold(this.pool, { showId, userId: user.id }) };
  }

  @Get('holds/:holdId')
  get(
    @CurrentUser() user: AuthUser,
    @Param('holdId', UuidParamPipe) holdId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Hold> {
    res.setHeader('Cache-Control', 'no-store');
    return getHold(this.pool, { holdId, userId: user.id });
  }

  @Put('holds/:holdId/seats')
  @RateLimit({ name: 'holds', limit: 60, windowMs: 60_000, by: 'ip' })
  replace(
    @CurrentUser() user: AuthUser,
    @Param('holdId', UuidParamPipe) holdId: string,
    @Body(new ZodValidationPipe(replaceHoldSeatsRequestSchema)) body: ReplaceHoldSeatsRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Hold> {
    this.limitOwner(user.id, res);
    res.setHeader('Cache-Control', 'no-store');
    return replaceHoldSeats(this.pool, { holdId, userId: user.id, seatIds: body.seatIds });
  }

  @Post('holds/:holdId/extend')
  @HttpCode(200)
  extend(
    @CurrentUser() user: AuthUser,
    @Param('holdId', UuidParamPipe) holdId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Hold> {
    res.setHeader('Cache-Control', 'no-store');
    return extendHold(this.pool, { holdId, userId: user.id });
  }

  @Delete('holds/:holdId')
  @HttpCode(204)
  async release(
    @CurrentUser() user: AuthUser,
    @Param('holdId', UuidParamPipe) holdId: string,
  ): Promise<void> {
    await releaseHold(this.pool, { holdId, userId: user.id });
  }

  /** Runs the reservation invariant checker on demand (operations; docs/07 §10). */
  @Get('admin/reservations/invariants')
  @Roles('PLATFORM_ADMIN')
  async invariants(): Promise<{ ok: boolean; violations: InvariantViolation[] }> {
    const violations = await findInvariantViolations(this.pool);
    return { ok: violations.length === 0, violations };
  }

  private limitOwner(userId: string, res: Response): void {
    if (!this.config.rateLimit.enabled) return;
    const result = this.ownerLimiter.hit(
      `holds|${userId}`,
      OWNER_HOLD_LIMIT.limit,
      OWNER_HOLD_LIMIT.windowMs,
    );
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      throw new DomainError('RATE_LIMITED', {
        detail: `Too many reservation attempts. Try again in ${result.retryAfterSeconds} seconds.`,
        meta: { retryAfterSeconds: result.retryAfterSeconds },
      });
    }
  }
}
