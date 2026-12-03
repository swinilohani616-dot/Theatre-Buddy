import { Inject, Injectable } from '@nestjs/common';
import {
  type CreateEventRequest,
  type CreateShowRequest,
  type ShowStatus,
  slugify,
  type UpdateShowRequest,
  type updateEventSchema,
} from '@theatre-buddy/contracts';
import { and, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import {
  events,
  halls,
  seatCategories,
  showCancellations,
  showCategoryPrices,
  shows,
  venues,
} from '../../../database/schema/index.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database, DbOrTx } from '../../platform/database/database.js';
import { isPgError, PG } from '../../platform/database/pg-errors.js';
import { DomainError } from '../../platform/http/domain-error.js';
import { type Actor, AuditService } from '../audit/audit.service.js';
import { StaffAccessService } from '../identity/staff-access.service.js';
import { layoutCategoryIds, materializeShowSeats } from '../layouts/layout-store.js';

type Created = { id: string };
type CategoryPrice = { categoryId: string; amountMinor: number };

/** Allowed show status transitions (docs/03 §5). Anything else is INVALID_STATE_TRANSITION. */
const TRANSITIONS: Record<'openSales' | 'closeSales' | 'cancel', ShowStatus[]> = {
  // Phase 8B: sales can be reopened after closing them.
  openSales: ['SCHEDULED', 'SALES_CLOSED'],
  closeSales: ['ON_SALE'],
  cancel: ['SCHEDULED', 'ON_SALE', 'SALES_CLOSED'],
};

function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

function translateShowError(error: unknown): never {
  if (isPgError(error, PG.EXCLUSION_VIOLATION, 'shows_no_overlap')) {
    throw new DomainError('HALL_OVERLAP', {
      detail:
        'Another show in this hall overlaps that time (including 15 minutes to turn the hall around).',
      fields: [{ path: 'startsAt', message: 'Overlaps another show in this hall' }],
    });
  }
  if (isPgError(error, PG.UNIQUE_VIOLATION, 'events_slug_unique')) {
    throw new DomainError('SLUG_TAKEN', { fields: [{ path: 'slug', message: 'Already in use' }] });
  }
  throw error;
}

/** Write side of events (movies), shows and show prices. */
@Injectable()
export class ShowsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly access: StaffAccessService,
  ) {}

  private async write<T>(work: (tx: DbOrTx) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(work);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      translateShowError(error);
    }
  }

  // Events ------------------------------------------------------------------------

  createEvent(actor: Actor, input: CreateEventRequest): Promise<Created> {
    return this.write(async (tx) => {
      const [row] = await tx
        .insert(events)
        .values({ ...input, slug: input.slug ?? slugify(input.title) })
        .returning();
      await this.audit.record(tx, actor, {
        action: 'event.create',
        entityType: 'event',
        entityId: row!.id,
        after: row,
      });
      return { id: row!.id };
    });
  }

  updateEvent(
    actor: Actor,
    id: string,
    input: z.infer<typeof updateEventSchema>,
  ): Promise<Created> {
    return this.write(async (tx) => {
      const [before] = await tx.select().from(events).where(eq(events.id, id)).for('update');
      if (!before) throw new DomainError('NOT_FOUND', { detail: 'Movie not found.' });
      const [after] = await tx.update(events).set(input).where(eq(events.id, id)).returning();
      await this.audit.record(tx, actor, {
        action: 'event.update',
        entityType: 'event',
        entityId: id,
        before,
        after,
      });
      return { id };
    });
  }

  // Shows -----------------------------------------------------------------------------

  async createShow(actor: Actor, input: CreateShowRequest): Promise<Created> {
    const hall = await this.loadHall(input.hallId);
    await this.access.assertCanManageVenue(actor.user, hall.venueId);
    if (hall.status !== 'ACTIVE') {
      throw new DomainError('VALIDATION_FAILED', {
        fields: [{ path: 'hallId', message: 'This hall is not active' }],
      });
    }
    if (!hall.formats.includes(input.format)) {
      throw new DomainError('VALIDATION_FAILED', {
        fields: [{ path: 'format', message: `This hall supports ${hall.formats.join(', ')}` }],
      });
    }
    const [event] = await this.db.select().from(events).where(eq(events.id, input.eventId));
    if (!event || event.status === 'ARCHIVED') {
      throw new DomainError('VALIDATION_FAILED', {
        fields: [{ path: 'eventId', message: 'Movie not found' }],
      });
    }
    const startsAt = new Date(input.startsAt);
    if (startsAt <= new Date()) {
      throw new DomainError('VALIDATION_FAILED', {
        fields: [{ path: 'startsAt', message: 'Must be in the future' }],
      });
    }

    return this.write(async (tx) => {
      const [row] = await tx
        .insert(shows)
        .values({
          eventId: event.id,
          hallId: hall.id,
          startsAt,
          endsAt: addMinutes(startsAt, event.durationMinutes),
          format: input.format,
          // Freeze the hall's current layout now; null until the hall has one (checked at open-sales).
          layoutId: hall.activeLayoutId,
        })
        .returning();
      if (input.prices) await this.replacePrices(tx, row!.id, hall.venueId, input.prices);
      await this.audit.record(tx, actor, {
        action: 'show.create',
        entityType: 'show',
        entityId: row!.id,
        after: { ...row, prices: input.prices ?? [] },
      });
      return { id: row!.id };
    });
  }

  /** Times and format can change only before sales open (docs/08 §4.13). */
  async updateShow(actor: Actor, showId: string, input: UpdateShowRequest): Promise<Created> {
    const { show, hall } = await this.loadShowForManager(actor, showId);
    if (show.status !== 'SCHEDULED') {
      throw new DomainError('INVALID_STATE_TRANSITION', {
        detail:
          'A show can only be changed before sales open. Cancel it and schedule a new one instead.',
      });
    }
    if (input.format && !hall.formats.includes(input.format)) {
      throw new DomainError('VALIDATION_FAILED', {
        fields: [{ path: 'format', message: `This hall supports ${hall.formats.join(', ')}` }],
      });
    }
    return this.write(async (tx) => {
      const changes: Partial<typeof shows.$inferInsert> = {};
      if (input.format) changes.format = input.format;
      if (input.startsAt) {
        const startsAt = new Date(input.startsAt);
        if (startsAt <= new Date()) {
          throw new DomainError('VALIDATION_FAILED', {
            fields: [{ path: 'startsAt', message: 'Must be in the future' }],
          });
        }
        const [event] = await tx.select().from(events).where(eq(events.id, show.eventId));
        changes.startsAt = startsAt;
        changes.endsAt = addMinutes(startsAt, event!.durationMinutes);
      }
      const [after] = await tx
        .update(shows)
        .set(changes)
        .where(and(eq(shows.id, showId), eq(shows.status, 'SCHEDULED')))
        .returning();
      if (!after) throw new DomainError('INVALID_STATE_TRANSITION');
      await this.audit.record(tx, actor, {
        action: 'show.update',
        entityType: 'show',
        entityId: showId,
        before: show,
        after,
      });
      return { id: showId };
    });
  }

  async setPrices(actor: Actor, showId: string, prices: CategoryPrice[]): Promise<Created> {
    const { show, hall } = await this.loadShowForManager(actor, showId);
    if (show.status !== 'SCHEDULED' && show.status !== 'ON_SALE') {
      throw new DomainError('INVALID_STATE_TRANSITION', {
        detail: 'Prices can no longer be changed for this show.',
      });
    }
    return this.write(async (tx) => {
      await this.replacePrices(tx, showId, hall.venueId, prices);
      await this.audit.record(tx, actor, {
        action: 'show.prices.set',
        entityType: 'show',
        entityId: showId,
        after: prices,
      });
      return { id: showId };
    });
  }

  /**
   * Opens sales. Requires a published movie, a future start time, and a price for every
   * seat category of the theatre, so no seat can ever be sold without a price.
   */
  async openSales(actor: Actor, showId: string): Promise<Created> {
    const { show, hall } = await this.loadShowForManager(actor, showId);
    this.assertTransition(show.status, 'openSales');
    if (show.startsAt <= new Date()) {
      throw new DomainError('INVALID_STATE_TRANSITION', {
        detail: 'This show has already started.',
      });
    }
    const [event] = await this.db.select().from(events).where(eq(events.id, show.eventId));
    if (event?.status !== 'PUBLISHED') {
      throw new DomainError('INVALID_STATE_TRANSITION', {
        detail: 'Publish the movie before opening sales.',
      });
    }
    const layoutId = show.layoutId ?? hall.activeLayoutId;
    if (!layoutId) {
      throw new DomainError('LAYOUT_REQUIRED', {
        detail: 'Publish a seat layout for this hall before opening sales.',
      });
    }
    // Every category that has sellable seats in this layout needs a price.
    const required = await layoutCategoryIds(this.db, layoutId);
    const priced = await this.db
      .select({ categoryId: showCategoryPrices.categoryId })
      .from(showCategoryPrices)
      .where(eq(showCategoryPrices.showId, showId));
    const pricedIds = new Set(priced.map((p) => p.categoryId));
    const missing = required.filter((id) => !pricedIds.has(id));
    if (missing.length > 0) {
      throw new DomainError('PRICES_INCOMPLETE', {
        detail: 'Set a price for every seat category used in this hall before opening sales.',
        meta: { missingCategoryIds: missing },
      });
    }
    // Status change, layout freeze and seat inventory commit together or not at all.
    return this.transition(actor, show, 'ON_SALE', 'show.open_sales', {
      set: { layoutId },
      then: async (tx) => {
        await materializeShowSeats(tx, showId, layoutId);
      },
    });
  }

  /**
   * Stops sales (ON_SALE → SALES_CLOSED). Live holds and bookings are untouched: customers
   * already paying can finish, nobody can start (holds need ON_SALE).
   */
  async closeSales(actor: Actor, showId: string): Promise<Created & { status: ShowStatus }> {
    const { show } = await this.loadShowForManager(actor, showId);
    this.assertTransition(show.status, 'closeSales');
    await this.transition(actor, show, 'SALES_CLOSED', 'show.close_sales');
    return { id: showId, status: 'SALES_CLOSED' };
  }

  /**
   * Cancels the show (Phase 8B). The status flips to CANCELLED at once, so nothing more can be
   * held or sold, and a `show_cancellations` row is written in the same transaction. The worker
   * then releases the show's holds and refunds its confirmed bookings in batches (see
   * `admin-operations/application/show-cancellation.ts`). Cancelling a cancelled show again is
   * a no-op, so retries are safe.
   */
  async cancelShow(
    actor: Actor,
    showId: string,
    options: { reason: string; notifyCustomers: boolean },
  ): Promise<Created> {
    const { show } = await this.loadShowForManager(actor, showId);
    if (show.status === 'CANCELLED') return { id: showId };
    this.assertTransition(show.status, 'cancel');
    return this.transition(actor, show, 'CANCELLED', 'show.cancel', {
      then: async (tx) => {
        await tx
          .insert(showCancellations)
          .values({
            showId,
            reason: options.reason,
            notifyCustomers: options.notifyCustomers,
            requestedBy: actor.user.id,
          })
          .onConflictDoNothing();
      },
      audit: { reason: options.reason, notifyCustomers: options.notifyCustomers },
    });
  }

  // Helpers ---------------------------------------------------------------------------------

  private assertTransition(status: ShowStatus, action: keyof typeof TRANSITIONS): void {
    if (!TRANSITIONS[action].includes(status)) {
      throw new DomainError('INVALID_STATE_TRANSITION', {
        detail: `Not allowed while the show is ${status.toLowerCase().replace('_', ' ')}.`,
      });
    }
  }

  /** Conditional update on the expected status: a concurrent change makes this fail cleanly. */
  private transition(
    actor: Actor,
    show: typeof shows.$inferSelect,
    to: ShowStatus,
    action: string,
    extra: {
      set?: Partial<typeof shows.$inferInsert>;
      then?: (tx: DbOrTx) => Promise<void>;
      /** Extra details for the audit record's `after`. */
      audit?: Record<string, unknown>;
    } = {},
  ): Promise<Created> {
    return this.write(async (tx) => {
      const [after] = await tx
        .update(shows)
        .set({ ...extra.set, status: to })
        .where(and(eq(shows.id, show.id), eq(shows.status, show.status)))
        .returning();
      if (!after)
        throw new DomainError('INVALID_STATE_TRANSITION', {
          detail: 'The show changed meanwhile. Reload and try again.',
        });
      await extra.then?.(tx);
      await this.audit.record(tx, actor, {
        action,
        entityType: 'show',
        entityId: show.id,
        before: { status: show.status },
        after: { status: to, ...extra.audit },
      });
      return { id: show.id };
    });
  }

  private async replacePrices(
    tx: DbOrTx,
    showId: string,
    venueId: string,
    prices: CategoryPrice[],
  ): Promise<void> {
    const ids = prices.map((p) => p.categoryId);
    const valid = await tx
      .select({ id: seatCategories.id })
      .from(seatCategories)
      .where(and(eq(seatCategories.venueId, venueId), inArray(seatCategories.id, ids)));
    if (valid.length !== new Set(ids).size) {
      throw new DomainError('VALIDATION_FAILED', {
        fields: [{ path: 'prices', message: 'Every category must belong to this theatre' }],
      });
    }
    const [venue] = await tx
      .select({ currency: venues.currency })
      .from(venues)
      .where(eq(venues.id, venueId));
    await tx.delete(showCategoryPrices).where(eq(showCategoryPrices.showId, showId));
    await tx.insert(showCategoryPrices).values(
      prices.map((p) => ({
        showId,
        categoryId: p.categoryId,
        priceMinor: p.amountMinor,
        currency: venue!.currency,
      })),
    );
  }

  private async loadHall(hallId: string) {
    const [hall] = await this.db.select().from(halls).where(eq(halls.id, hallId));
    if (!hall) {
      throw new DomainError('VALIDATION_FAILED', {
        fields: [{ path: 'hallId', message: 'Hall not found' }],
      });
    }
    return hall;
  }

  private async loadShowForManager(actor: Actor, showId: string) {
    const [row] = await this.db
      .select({ show: shows, hall: halls })
      .from(shows)
      .innerJoin(halls, eq(halls.id, shows.hallId))
      .where(eq(shows.id, showId));
    if (!row) throw new DomainError('NOT_FOUND', { detail: 'Show not found.' });
    await this.access.assertCanManageVenue(actor.user, row.hall.venueId);
    return row;
  }
}
