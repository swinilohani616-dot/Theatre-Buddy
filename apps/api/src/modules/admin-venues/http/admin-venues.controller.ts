import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  adminVenueListQuerySchema,
  createLayoutSchema,
  type AdminCity,
  type AdminHallDetail,
  type AdminOverview,
  type AdminVenueDetail,
  type AdminVenueListQuery,
  type AdminVenuePage,
  type LayoutValidationReport,
  type LayoutVersion,
  type LayoutVersionSpec,
} from '@theatre-buddy/contracts';
import type { z } from 'zod';
import { CurrentUser, Roles } from '../../../platform/auth/decorators.js';
import type { AuthUser } from '../../../platform/auth/token.service.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { AdminVenuesService } from '../application/admin-venues.service.js';

const id = (name: string) => Param(name, UuidParamPipe);

/**
 * Admin read endpoints for Phase 8A (listed in the Phase 8A report of PROJECT_PROGRESS.md). Writes stay on the Phase 2/3 controllers
 * (catalog, layouts). Staff are scoped to their theatres inside AdminVenuesService.
 */
@Controller('admin')
@Roles('PLATFORM_ADMIN', 'STAFF')
export class AdminVenuesController {
  constructor(private readonly service: AdminVenuesService) {}

  @Get('overview')
  overview(@CurrentUser() user: AuthUser): Promise<AdminOverview> {
    return this.service.overview(user);
  }

  @Get('cities')
  cities(): Promise<AdminCity[]> {
    return this.service.cities();
  }

  @Get('venues')
  venues(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(adminVenueListQuerySchema)) query: AdminVenueListQuery,
  ): Promise<AdminVenuePage> {
    return this.service.listVenues(user, query);
  }

  @Get('venues/:venueId')
  venue(@CurrentUser() user: AuthUser, @id('venueId') venueId: string): Promise<AdminVenueDetail> {
    return this.service.venue(user, venueId);
  }

  @Get('halls/:hallId')
  hall(@CurrentUser() user: AuthUser, @id('hallId') hallId: string): Promise<AdminHallDetail> {
    return this.service.hall(user, hallId);
  }

  @Get('halls/:hallId/layouts')
  layoutVersions(
    @CurrentUser() user: AuthUser,
    @id('hallId') hallId: string,
  ): Promise<{ items: LayoutVersion[] }> {
    return this.service.layoutVersions(user, hallId);
  }

  /** Validates a spec without saving it: the editor's "Check layout". Not a write, not audited. */
  @Post('halls/:hallId/layouts/validate')
  @HttpCode(200)
  validate(
    @CurrentUser() user: AuthUser,
    @id('hallId') hallId: string,
    @Body(new ZodValidationPipe(createLayoutSchema)) body: z.infer<typeof createLayoutSchema>,
  ): Promise<LayoutValidationReport> {
    return this.service.validateLayout(user, hallId, body.spec);
  }

  @Get('layouts/:layoutId/spec')
  layoutSpec(
    @CurrentUser() user: AuthUser,
    @id('layoutId') layoutId: string,
  ): Promise<LayoutVersionSpec> {
    return this.service.layoutSpec(user, layoutId);
  }
}
