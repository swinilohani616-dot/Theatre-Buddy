import { Body, Controller, Get, Headers, Inject, Param, Post, Query, Res } from '@nestjs/common';
import {
  adminBookingsQuerySchema,
  adminRefundRequestSchema,
  type AdminBookingDetail,
  type AdminBookingPage,
  type AdminRefundRequest,
  type AdminRefundResponse,
} from '@theatre-buddy/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { Roles } from '../../../platform/auth/decorators.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { Actor } from '../../audit/audit.service.js';
import { requireIdempotencyKey } from '../../bookings/http/idempotency-key.js';
import type { PaymentDeps } from '../../payments/application/record-payment-status.js';
import { adminRefundBooking } from '../application/admin-refund.js';
import { getBookingDetail, searchBookings } from '../application/booking-queries.js';
import { VenueScope } from '../application/venue-scope.js';
import { ADMIN_PAYMENT_DEPS } from '../admin-operations.deps.js';

/**
 * Admin bookings, Phase 8B (docs/04 §11): search, detail and full refund. Staff see the
 * bookings of their theatres; refunds need a manager of the booking's theatre.
 */
@Controller('admin/bookings')
@Roles('PLATFORM_ADMIN', 'STAFF')
export class AdminBookingsController {
  constructor(@Inject(ADMIN_PAYMENT_DEPS) private readonly deps: PaymentDeps) {}

  private scope(actor: Actor): Promise<VenueScope> {
    return VenueScope.load(this.deps.pool, actor.user);
  }

  @Get()
  async search(
    @Actor() actor: Actor,
    @Query(new ZodValidationPipe(adminBookingsQuerySchema))
    query: z.infer<typeof adminBookingsQuerySchema>,
  ): Promise<AdminBookingPage> {
    return searchBookings(this.deps.pool, await this.scope(actor), query);
  }

  @Get(':bookingId')
  async detail(
    @Actor() actor: Actor,
    @Param('bookingId', UuidParamPipe) bookingId: string,
  ): Promise<AdminBookingDetail> {
    return getBookingDetail(this.deps.pool, await this.scope(actor), bookingId);
  }

  /** 202 while the refund is on its way to the provider, 200 when nothing had to be paid back. */
  @Post(':bookingId/refund')
  async refund(
    @Actor() actor: Actor,
    @Param('bookingId', UuidParamPipe) bookingId: string,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Body(new ZodValidationPipe(adminRefundRequestSchema)) body: AdminRefundRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdminRefundResponse> {
    const idempotencyKey = requireIdempotencyKey(rawKey);
    const result = await adminRefundBooking(this.deps, await this.scope(actor), actor, {
      bookingId,
      reason: body.reason,
      idempotencyKey,
    });
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }
}
