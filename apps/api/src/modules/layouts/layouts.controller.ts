import { Body, Controller, Get, HttpCode, Param, Post, Res } from '@nestjs/common';
import { createLayoutSchema, type Layout, type SeatMap } from '@theatre-buddy/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { Public, Roles } from '../../platform/auth/decorators.js';
import { DomainError } from '../../platform/http/domain-error.js';
import { UuidParamPipe } from '../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../platform/http/zod-validation.pipe.js';
import { Actor } from '../audit/audit.service.js';
import { LayoutReader } from './layout-reader.js';
import { LayoutsService } from './layouts.service.js';

/** docs/04 §5 and §11. */
@Controller()
export class LayoutsController {
  constructor(
    private readonly layouts: LayoutsService,
    private readonly reader: LayoutReader,
  ) {}

  @Post('admin/halls/:hallId/layouts')
  @Roles('PLATFORM_ADMIN', 'STAFF')
  create(
    @Actor() actor: Actor,
    @Param('hallId', UuidParamPipe) hallId: string,
    @Body(new ZodValidationPipe(createLayoutSchema)) body: z.infer<typeof createLayoutSchema>,
  ) {
    return this.layouts.create(actor, hallId, body.spec);
  }

  @Post('admin/layouts/:layoutId/publish')
  @Roles('PLATFORM_ADMIN', 'STAFF')
  @HttpCode(200)
  publish(@Actor() actor: Actor, @Param('layoutId', UuidParamPipe) layoutId: string) {
    return this.layouts.publish(actor, layoutId);
  }

  @Get('admin/layouts/:layoutId')
  @Roles('PLATFORM_ADMIN', 'STAFF')
  preview(
    @Actor() actor: Actor,
    @Param('layoutId', UuidParamPipe) layoutId: string,
  ): Promise<Layout> {
    return this.layouts.preview(actor, layoutId);
  }

  /**
   * Published layouts never change (enforced by database triggers), so the response can be
   * cached by browsers and CDNs forever, keyed by the layout id.
   */
  @Get('layouts/:layoutId')
  @Public()
  async get(
    @Param('layoutId', UuidParamPipe) layoutId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Layout> {
    const layout = await this.reader.load(layoutId, true);
    if (!layout) throw new DomainError('NOT_FOUND', { detail: 'Layout not found.' });
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return layout;
  }

  /** Live seat states: small, never cached. */
  @Get('shows/:showId/seat-map')
  @Public()
  async seatMap(
    @Param('showId', UuidParamPipe) showId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SeatMap> {
    const map = await this.reader.seatMap(showId);
    if (!map) throw new DomainError('NOT_FOUND', { detail: 'No seat map for this show.' });
    res.setHeader('Cache-Control', 'no-store');
    return map;
  }
}
