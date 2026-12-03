import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  createBookingRequestSchema,
  myBookingsQuerySchema,
  quoteRequestSchema,
  type BookingDetail,
  type CancelBookingResponse,
  type CreateBookingRequest,
  type CreateBookingResponse,
  type MyBookingsQuery,
  type MyBookingsResponse,
  type QuoteRequest,
  type QuoteResponse,
} from '@theatre-buddy/contracts';
import type { Response } from 'express';
import type pg from 'pg';
import { CurrentUser, RateLimit } from '../../../platform/auth/decorators.js';
import type { AuthUser } from '../../../platform/auth/token.service.js';
import { DB_POOL } from '../../../platform/database/database.module.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { StaffAccessService } from '../../identity/staff-access.service.js';
import type { PaymentDeps } from '../../payments/application/record-payment-status.js';
import { cancelBooking } from '../application/cancel-booking.js';
import { createBooking, quoteHold } from '../application/checkout.js';
import { getBookingDetail, listMyBookings } from '../application/read-bookings.js';
import { CHECKOUT_DEPS } from '../checkout-deps.js';
import { requireIdempotencyKey } from './idempotency-key.js';

/**
 * Bookings and checkout (docs/04 §8). Signed-in customers only (guest checkout is off, D3).
 * Responses carry live state (deadlines, statuses), so they are never cached.
 */
@Controller()
export class BookingsController {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    @Inject(CHECKOUT_DEPS) private readonly deps: PaymentDeps,
    private readonly staff: StaffAccessService,
  ) {}

  @Post('bookings/quote')
  @HttpCode(200)
  @RateLimit({ name: 'quote', limit: 60, windowMs: 60_000, by: 'ip' })
  quote(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(quoteRequestSchema)) body: QuoteRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<QuoteResponse> {
    res.setHeader('Cache-Control', 'no-store');
    return quoteHold(this.pool, { ...body, userId: user.id });
  }

  @Post('bookings')
  @RateLimit({ name: 'checkout', limit: 30, windowMs: 60_000, by: 'ip' })
  async create(
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Body(new ZodValidationPipe(createBookingRequestSchema)) body: CreateBookingRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CreateBookingResponse> {
    const idempotencyKey = requireIdempotencyKey(rawKey);
    const { rows } = await this.pool.query<{ email: string }>(
      `SELECT email::text AS email FROM users WHERE id = $1`,
      [user.id],
    );
    if (!rows[0]) throw new DomainError('UNAUTHENTICATED');
    const result = await createBooking(this.pool, this.deps, {
      ...body,
      userId: user.id,
      accountEmail: rows[0].email,
      idempotencyKey,
    });
    res.status(result.status);
    res.setHeader('Cache-Control', 'no-store');
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  @Get('bookings/:bookingId')
  detail(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', UuidParamPipe) bookingId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BookingDetail> {
    res.setHeader('Cache-Control', 'no-store');
    return getBookingDetail(this.pool, bookingId, {
      userId: user.id,
      // Theatre staff can look up bookings for their own theatres (docs/04 §8 "Staff(venue)").
      canReadVenue: (venueId) =>
        this.staff.canManageVenue(user, venueId, ['VENUE_MANAGER', 'BOX_OFFICE']),
    });
  }

  @Get('me/bookings')
  mine(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(myBookingsQuerySchema)) query: MyBookingsQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MyBookingsResponse> {
    res.setHeader('Cache-Control', 'no-store');
    return listMyBookings(this.pool, user.id, query);
  }

  @Post('bookings/:bookingId/cancel')
  @RateLimit({ name: 'cancel', limit: 20, windowMs: 60_000, by: 'ip' })
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', UuidParamPipe) bookingId: string,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CancelBookingResponse> {
    const result = await cancelBooking(this.deps, {
      bookingId,
      userId: user.id,
      idempotencyKey: requireIdempotencyKey(rawKey),
    });
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }
}
