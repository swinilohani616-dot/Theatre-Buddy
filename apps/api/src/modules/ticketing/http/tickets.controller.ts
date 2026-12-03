import { Body, Controller, Get, HttpCode, Inject, Param, Post, Res } from '@nestjs/common';
import {
  ticketVerifyRequestSchema,
  type TicketListResponse,
  type TicketVerifyRequest,
  type TicketVerifyResponse,
} from '@theatre-buddy/contracts';
import type { Response } from 'express';
import type pg from 'pg';
import { CurrentUser, RateLimit, Roles } from '../../../platform/auth/decorators.js';
import type { AuthUser } from '../../../platform/auth/token.service.js';
import { DB_POOL } from '../../../platform/database/database.module.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { StaffAccessService } from '../../identity/staff-access.service.js';
import { ticketQrSvg } from '../qr.js';
import { TicketSigner } from '../ticket-signer.js';
import {
  listBookingTickets,
  ownedTicketToken,
  venueOfShow,
  verifyTicket,
} from '../application/tickets.js';

/** Tickets (docs/04 §10). */
@Controller()
export class TicketsController {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly signer: TicketSigner,
    private readonly staff: StaffAccessService,
  ) {}

  @Get('bookings/:bookingId/tickets')
  list(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', UuidParamPipe) bookingId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TicketListResponse> {
    res.setHeader('Cache-Control', 'private, no-store');
    return listBookingTickets(this.pool, this.signer, { bookingId, userId: user.id });
  }

  /** The QR image of one ticket, for its owner only. */
  @Get('tickets/:ticketId/qr.svg')
  async qr(
    @CurrentUser() user: AuthUser,
    @Param('ticketId', UuidParamPipe) ticketId: string,
    @Res() res: Response,
  ): Promise<void> {
    const token = await ownedTicketToken(this.pool, this.signer, { ticketId, userId: user.id });
    const svg = await ticketQrSvg(token, { widthPx: 256 });
    res
      .status(200)
      .setHeader('Content-Type', 'image/svg+xml; charset=utf-8')
      .setHeader('Cache-Control', 'private, no-store')
      .send(svg);
  }

  /**
   * Door scanner (staff with a SCANNER, BOX_OFFICE or VENUE_MANAGER role at the show's theatre,
   * or platform admins). Always 200 with a result the scanner displays.
   */
  @Post('tickets/verify')
  @HttpCode(200)
  @Roles('STAFF', 'PLATFORM_ADMIN')
  @RateLimit({ name: 'ticket-verify', limit: 600, windowMs: 60_000, by: 'ip' })
  async verify(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(ticketVerifyRequestSchema)) body: TicketVerifyRequest,
  ): Promise<TicketVerifyResponse> {
    const venueId = await venueOfShow(this.pool, body.showId);
    if (
      !venueId ||
      !(await this.staff.canManageVenue(user, venueId, ['SCANNER', 'BOX_OFFICE', 'VENUE_MANAGER']))
    ) {
      throw new DomainError('FORBIDDEN', { detail: 'You cannot scan tickets for this show.' });
    }
    return verifyTicket(this.pool, this.signer, { ...body, scannedBy: user.id });
  }
}
