import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  couponQuerySchema,
  createCouponSchema,
  updateCouponSchema,
  type AdminCoupon,
  type AdminCouponPage,
  type CreateCouponRequest,
  type UpdateCouponRequest,
} from '@theatre-buddy/contracts';
import type { z } from 'zod';
import { Roles } from '../../../platform/auth/decorators.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { Actor } from '../../audit/audit.service.js';
import { AdminCouponsService } from './admin-coupons.service.js';

/** Coupon administration for platform admins (docs/04 §11). Deactivate with PATCH status. */
@Controller('admin/coupons')
@Roles('PLATFORM_ADMIN')
export class AdminCouponsController {
  constructor(private readonly coupons: AdminCouponsService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(couponQuerySchema)) query: z.infer<typeof couponQuerySchema>,
  ): Promise<AdminCouponPage> {
    return this.coupons.list(query);
  }

  @Get(':couponId')
  get(@Param('couponId', UuidParamPipe) id: string): Promise<AdminCoupon> {
    return this.coupons.get(id);
  }

  @Post()
  create(
    @Actor() actor: Actor,
    @Body(new ZodValidationPipe(createCouponSchema)) body: CreateCouponRequest,
  ): Promise<AdminCoupon> {
    return this.coupons.create(actor, body);
  }

  @Patch(':couponId')
  update(
    @Actor() actor: Actor,
    @Param('couponId', UuidParamPipe) id: string,
    @Body(new ZodValidationPipe(updateCouponSchema)) body: UpdateCouponRequest,
  ): Promise<AdminCoupon> {
    return this.coupons.update(actor, id, body);
  }
}
