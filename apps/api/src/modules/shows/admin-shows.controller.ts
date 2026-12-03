import { Body, Controller, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import {
  createEventSchema,
  createShowSchema,
  setShowPricesSchema,
  updateEventSchema,
  updateShowSchema,
} from '@theatre-buddy/contracts';
import type { z } from 'zod';
import { Roles } from '../../platform/auth/decorators.js';
import { UuidParamPipe } from '../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../platform/http/zod-validation.pipe.js';
import { Actor } from '../audit/audit.service.js';
import { ShowsService } from './shows.service.js';

const body = <T extends z.ZodType>(schema: T) => Body(new ZodValidationPipe(schema));
const id = (name: string) => Param(name, UuidParamPipe);

/** docs/04 §11: movies are global (admins); shows belong to a theatre (its managers). */
@Controller('admin')
@Roles('PLATFORM_ADMIN', 'STAFF')
export class AdminShowsController {
  constructor(private readonly shows: ShowsService) {}

  @Post('events')
  @Roles('PLATFORM_ADMIN')
  createEvent(
    @Actor() actor: Actor,
    @body(createEventSchema) input: z.infer<typeof createEventSchema>,
  ) {
    return this.shows.createEvent(actor, input);
  }

  @Patch('events/:eventId')
  @Roles('PLATFORM_ADMIN')
  updateEvent(
    @Actor() actor: Actor,
    @id('eventId') eventId: string,
    @body(updateEventSchema) input: z.infer<typeof updateEventSchema>,
  ) {
    return this.shows.updateEvent(actor, eventId, input);
  }

  @Post('shows')
  createShow(
    @Actor() actor: Actor,
    @body(createShowSchema) input: z.infer<typeof createShowSchema>,
  ) {
    return this.shows.createShow(actor, input);
  }

  @Patch('shows/:showId')
  updateShow(
    @Actor() actor: Actor,
    @id('showId') showId: string,
    @body(updateShowSchema) input: z.infer<typeof updateShowSchema>,
  ) {
    return this.shows.updateShow(actor, showId, input);
  }

  @Put('shows/:showId/prices')
  setPrices(
    @Actor() actor: Actor,
    @id('showId') showId: string,
    @body(setShowPricesSchema) input: z.infer<typeof setShowPricesSchema>,
  ) {
    return this.shows.setPrices(actor, showId, input.prices);
  }

  @Post('shows/:showId/open-sales')
  @HttpCode(200)
  openSales(@Actor() actor: Actor, @id('showId') showId: string) {
    return this.shows.openSales(actor, showId);
  }

  @Post('shows/:showId/close-sales')
  @HttpCode(200)
  closeSales(@Actor() actor: Actor, @id('showId') showId: string) {
    return this.shows.closeSales(actor, showId);
  }

  // POST shows/:showId/cancel moved to AdminShowOperationsController (Phase 8B): it now
  // starts a mass refund and returns its progress.
}
