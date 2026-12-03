import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import {
  adminShowsQuerySchema,
  blockSeatsRequestSchema,
  bulkShowPricesRequestSchema,
  cancelShowRequestSchema,
  scheduleShowsRequestSchema,
  unblockSeatsRequestSchema,
  type AdminOperationsOptions,
  type AdminShowDetail,
  type AdminShowPage,
  type CancelShowResponse,
  type SchedulePreviewResponse,
  type ScheduleShowsResponse,
  type SeatBlockResult,
  type SeatMap,
  type ShowOccupancy,
} from '@theatre-buddy/contracts';
import type { Response } from 'express';
import type pg from 'pg';
import type { z } from 'zod';
import { Roles } from '../../../platform/auth/decorators.js';
import { DB_POOL } from '../../../platform/database/database.module.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { Actor } from '../../audit/audit.service.js';
import { ShowsService } from '../../shows/shows.service.js';
import { loadOptions } from '../application/options.js';
import { previewSchedule, scheduleShows } from '../application/schedule-shows.js';
import {
  adminSeatMap,
  blockShowSeats,
  showOccupancy,
  unblockShowSeats,
} from '../application/seat-monitor.js';
import { bulkSetPrices } from '../application/show-pricing.js';
import { cancellationProgress, getShow, listShows } from '../application/show-queries.js';
import { VenueScope } from '../application/venue-scope.js';

const body = <T extends z.ZodType>(schema: T) => Body(new ZodValidationPipe(schema));
const showId = () => Param('showId', UuidParamPipe);

/**
 * Admin shows, Phase 8B (docs/04 §11): list and detail, scheduling with recurrence, the
 * pricing grid, cancellation with mass refund, the live seat monitor and seat blocking.
 * Platform admins see every theatre; staff see the theatres they work at, and only managers
 * may change anything (checked per theatre by `VenueScope`). Every write is audited.
 */
@Controller('admin')
@Roles('PLATFORM_ADMIN', 'STAFF')
export class AdminShowOperationsController {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly shows: ShowsService,
  ) {}

  private scope(actor: Actor): Promise<VenueScope> {
    return VenueScope.load(this.pool, actor.user);
  }

  @Get('operations/options')
  async options(@Actor() actor: Actor): Promise<AdminOperationsOptions> {
    return loadOptions(this.pool, await this.scope(actor));
  }

  @Get('shows')
  async list(
    @Actor() actor: Actor,
    @Query(new ZodValidationPipe(adminShowsQuerySchema))
    query: z.infer<typeof adminShowsQuerySchema>,
  ): Promise<AdminShowPage> {
    return listShows(this.pool, await this.scope(actor), query);
  }

  @Post('shows/schedule/preview')
  @HttpCode(200)
  async preview(
    @Actor() actor: Actor,
    @body(scheduleShowsRequestSchema) input: z.infer<typeof scheduleShowsRequestSchema>,
  ): Promise<SchedulePreviewResponse> {
    return previewSchedule(this.pool, await this.scope(actor), input);
  }

  @Post('shows/schedule')
  async schedule(
    @Actor() actor: Actor,
    @body(scheduleShowsRequestSchema) input: z.infer<typeof scheduleShowsRequestSchema>,
  ): Promise<ScheduleShowsResponse> {
    return scheduleShows(this.pool, await this.scope(actor), actor, input);
  }

  @Put('shows/prices')
  async bulkPrices(
    @Actor() actor: Actor,
    @body(bulkShowPricesRequestSchema) input: z.infer<typeof bulkShowPricesRequestSchema>,
  ): Promise<{ updated: number }> {
    return bulkSetPrices(this.pool, await this.scope(actor), actor, input);
  }

  @Get('shows/:showId')
  async detail(@Actor() actor: Actor, @showId() id: string): Promise<AdminShowDetail> {
    return getShow(this.pool, await this.scope(actor), id);
  }

  /** Same shape as the public seat map, for every show an admin may see. Never cached. */
  @Get('shows/:showId/seat-map')
  async seatMap(
    @Actor() actor: Actor,
    @showId() id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SeatMap> {
    res.setHeader('Cache-Control', 'no-store');
    return adminSeatMap(this.pool, await this.scope(actor), id);
  }

  @Get('shows/:showId/occupancy')
  async occupancy(
    @Actor() actor: Actor,
    @showId() id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ShowOccupancy> {
    res.setHeader('Cache-Control', 'no-store');
    return showOccupancy(this.pool, await this.scope(actor), id);
  }

  @Post('shows/:showId/seats/block')
  @HttpCode(200)
  async block(
    @Actor() actor: Actor,
    @showId() id: string,
    @body(blockSeatsRequestSchema) input: z.infer<typeof blockSeatsRequestSchema>,
  ): Promise<SeatBlockResult> {
    return blockShowSeats(this.pool, await this.scope(actor), actor, id, input);
  }

  @Post('shows/:showId/seats/unblock')
  @HttpCode(200)
  async unblock(
    @Actor() actor: Actor,
    @showId() id: string,
    @body(unblockSeatsRequestSchema) input: z.infer<typeof unblockSeatsRequestSchema>,
  ): Promise<SeatBlockResult> {
    return unblockShowSeats(this.pool, await this.scope(actor), actor, id, input);
  }

  /**
   * Cancels the show and starts the mass refund (run by the worker); answers with its
   * progress. Repeating it is harmless and returns the current progress.
   */
  @Post('shows/:showId/cancel')
  @HttpCode(200)
  async cancel(
    @Actor() actor: Actor,
    @showId() id: string,
    @body(cancelShowRequestSchema) input: z.infer<typeof cancelShowRequestSchema>,
  ): Promise<CancelShowResponse> {
    await this.shows.cancelShow(actor, id, input);
    const progress = (await cancellationProgress(this.pool, [id])).get(id);
    if (!progress) throw new Error(`Show ${id} was cancelled without a cancellation record`);
    return { id, status: 'CANCELLED', cancellation: progress };
  }
}
