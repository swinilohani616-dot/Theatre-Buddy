import { Inject, Injectable } from '@nestjs/common';
import {
  type CreateCityRequest,
  type CreateVenueRequest,
  type GrantStaffRoleRequest,
  slugify,
  type UpdateVenueRequest,
  type createHallSchema,
  type createSeatCategorySchema,
  type updateCitySchema,
  type updateHallSchema,
  type updateSeatCategorySchema,
} from '@theatre-buddy/contracts';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import {
  cities,
  halls,
  seatCategories,
  users,
  venueStaffRoles,
  venues,
} from '../../../database/schema/index.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database, DbOrTx } from '../../platform/database/database.js';
import { isPgError, PG } from '../../platform/database/pg-errors.js';
import { DomainError } from '../../platform/http/domain-error.js';
import { type Actor, AuditService } from '../audit/audit.service.js';
import { StaffAccessService } from '../identity/staff-access.service.js';

/** Maps unique-constraint names to the error and field they mean for the caller. */
const UNIQUE_ERRORS: Record<string, { code: 'SLUG_TAKEN' | 'NAME_TAKEN'; field: string }> = {
  cities_slug_unique: { code: 'SLUG_TAKEN', field: 'slug' },
  cities_country_region_name_unique: { code: 'NAME_TAKEN', field: 'name' },
  venues_slug_unique: { code: 'SLUG_TAKEN', field: 'slug' },
  halls_venue_name_unique: { code: 'NAME_TAKEN', field: 'name' },
  seat_categories_venue_code_unique: { code: 'NAME_TAKEN', field: 'code' },
};

export function translateCatalogError(error: unknown): never {
  for (const [constraint, mapped] of Object.entries(UNIQUE_ERRORS)) {
    if (isPgError(error, PG.UNIQUE_VIOLATION, constraint)) {
      throw new DomainError(mapped.code, {
        fields: [{ path: mapped.field, message: 'Already in use' }],
      });
    }
  }
  throw error;
}

type Created = { id: string };

/**
 * Write side of the catalog: cities, theatres (venues), halls, seat categories, staff.
 * Platform admins create cities and theatres; theatre managers maintain their own theatre.
 */
@Injectable()
export class CatalogService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly access: StaffAccessService,
  ) {}

  /** Runs `work` in a transaction and translates constraint violations into domain errors. */
  private async write<T>(work: (tx: DbOrTx) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(work);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      translateCatalogError(error);
    }
  }

  // Cities ---------------------------------------------------------------------

  createCity(actor: Actor, input: CreateCityRequest): Promise<Created> {
    return this.write(async (tx) => {
      const [row] = await tx
        .insert(cities)
        .values({ ...input, slug: input.slug ?? slugify(input.name) })
        .returning();
      await this.audit.record(tx, actor, {
        action: 'city.create',
        entityType: 'city',
        entityId: row!.id,
        after: row,
      });
      return { id: row!.id };
    });
  }

  updateCity(actor: Actor, id: string, input: z.infer<typeof updateCitySchema>): Promise<Created> {
    return this.write(async (tx) => {
      const [before] = await tx.select().from(cities).where(eq(cities.id, id)).for('update');
      if (!before) throw new DomainError('NOT_FOUND', { detail: 'City not found.' });
      const [after] = await tx.update(cities).set(input).where(eq(cities.id, id)).returning();
      await this.audit.record(tx, actor, {
        action: 'city.update',
        entityType: 'city',
        entityId: id,
        before,
        after,
      });
      return { id };
    });
  }

  // Venues -----------------------------------------------------------------------

  createVenue(actor: Actor, input: CreateVenueRequest): Promise<Created> {
    return this.write(async (tx) => {
      const [city] = await tx.select().from(cities).where(eq(cities.id, input.cityId));
      if (!city) {
        throw new DomainError('VALIDATION_FAILED', {
          fields: [{ path: 'cityId', message: 'City not found' }],
        });
      }
      const [row] = await tx
        .insert(venues)
        .values({
          ...input,
          slug: input.slug ?? slugify(`${input.name} ${city.name}`),
          timezone: input.timezone ?? city.timezone,
        })
        .returning();
      await this.audit.record(tx, actor, {
        action: 'venue.create',
        entityType: 'venue',
        entityId: row!.id,
        after: row,
      });
      return { id: row!.id };
    });
  }

  async updateVenue(actor: Actor, id: string, input: UpdateVenueRequest): Promise<Created> {
    await this.access.assertCanManageVenue(actor.user, id);
    return this.write(async (tx) => {
      const [before] = await tx.select().from(venues).where(eq(venues.id, id)).for('update');
      if (!before) throw new DomainError('NOT_FOUND', { detail: 'Theatre not found.' });
      const [after] = await tx.update(venues).set(input).where(eq(venues.id, id)).returning();
      await this.audit.record(tx, actor, {
        action: 'venue.update',
        entityType: 'venue',
        entityId: id,
        before,
        after,
      });
      return { id };
    });
  }

  /** Grants a venue role, promoting a customer account to STAFF. Granting twice is a no-op. */
  grantStaffRole(actor: Actor, venueId: string, input: GrantStaffRoleRequest): Promise<Created> {
    return this.write(async (tx) => {
      const [venue] = await tx.select({ id: venues.id }).from(venues).where(eq(venues.id, venueId));
      if (!venue) throw new DomainError('NOT_FOUND', { detail: 'Theatre not found.' });
      const [user] = await tx.select().from(users).where(eq(users.email, input.email));
      if (!user || user.status === 'DELETED') {
        throw new DomainError('VALIDATION_FAILED', {
          fields: [{ path: 'email', message: 'No account uses this email' }],
        });
      }
      if (user.role === 'CUSTOMER') {
        await tx.update(users).set({ role: 'STAFF' }).where(eq(users.id, user.id));
      }
      const [row] = await tx
        .insert(venueStaffRoles)
        .values({ userId: user.id, venueId, role: input.role, grantedBy: actor.user.id })
        .onConflictDoUpdate({
          target: [venueStaffRoles.userId, venueStaffRoles.venueId, venueStaffRoles.role],
          set: { grantedBy: actor.user.id },
        })
        .returning();
      await this.audit.record(tx, actor, {
        action: 'venue.staff.grant',
        entityType: 'venue',
        entityId: venueId,
        after: { userId: user.id, role: input.role },
      });
      return { id: row!.id };
    });
  }

  revokeStaffRole(actor: Actor, venueId: string, roleId: string): Promise<void> {
    return this.write(async (tx) => {
      const [removed] = await tx
        .delete(venueStaffRoles)
        .where(and(eq(venueStaffRoles.id, roleId), eq(venueStaffRoles.venueId, venueId)))
        .returning();
      if (!removed) throw new DomainError('NOT_FOUND', { detail: 'Staff role not found.' });
      await this.audit.record(tx, actor, {
        action: 'venue.staff.revoke',
        entityType: 'venue',
        entityId: venueId,
        before: { userId: removed.userId, role: removed.role },
      });
    });
  }

  // Halls -------------------------------------------------------------------------

  async createHall(
    actor: Actor,
    venueId: string,
    input: z.infer<typeof createHallSchema>,
  ): Promise<Created> {
    await this.assertVenueExists(venueId);
    await this.access.assertCanManageVenue(actor.user, venueId);
    return this.write(async (tx) => {
      const [row] = await tx
        .insert(halls)
        .values({ ...input, venueId })
        .returning();
      await this.audit.record(tx, actor, {
        action: 'hall.create',
        entityType: 'hall',
        entityId: row!.id,
        after: row,
      });
      return { id: row!.id };
    });
  }

  async updateHall(
    actor: Actor,
    hallId: string,
    input: z.infer<typeof updateHallSchema>,
  ): Promise<Created> {
    const [hall] = await this.db.select().from(halls).where(eq(halls.id, hallId));
    if (!hall) throw new DomainError('NOT_FOUND', { detail: 'Hall not found.' });
    await this.access.assertCanManageVenue(actor.user, hall.venueId);
    return this.write(async (tx) => {
      const [after] = await tx.update(halls).set(input).where(eq(halls.id, hallId)).returning();
      await this.audit.record(tx, actor, {
        action: 'hall.update',
        entityType: 'hall',
        entityId: hallId,
        before: hall,
        after,
      });
      return { id: hallId };
    });
  }

  // Seat categories ---------------------------------------------------------------------

  async createSeatCategory(
    actor: Actor,
    venueId: string,
    input: z.infer<typeof createSeatCategorySchema>,
  ): Promise<Created> {
    await this.assertVenueExists(venueId);
    await this.access.assertCanManageVenue(actor.user, venueId);
    return this.write(async (tx) => {
      const [row] = await tx
        .insert(seatCategories)
        .values({ ...input, venueId })
        .returning();
      await this.audit.record(tx, actor, {
        action: 'seat_category.create',
        entityType: 'seat_category',
        entityId: row!.id,
        after: row,
      });
      return { id: row!.id };
    });
  }

  async updateSeatCategory(
    actor: Actor,
    categoryId: string,
    input: z.infer<typeof updateSeatCategorySchema>,
  ): Promise<Created> {
    const [category] = await this.db
      .select()
      .from(seatCategories)
      .where(eq(seatCategories.id, categoryId));
    if (!category) throw new DomainError('NOT_FOUND', { detail: 'Seat category not found.' });
    await this.access.assertCanManageVenue(actor.user, category.venueId);
    return this.write(async (tx) => {
      const [after] = await tx
        .update(seatCategories)
        .set(input)
        .where(eq(seatCategories.id, categoryId))
        .returning();
      await this.audit.record(tx, actor, {
        action: 'seat_category.update',
        entityType: 'seat_category',
        entityId: categoryId,
        before: category,
        after,
      });
      return { id: categoryId };
    });
  }

  private async assertVenueExists(venueId: string): Promise<void> {
    const [venue] = await this.db
      .select({ id: venues.id })
      .from(venues)
      .where(eq(venues.id, venueId));
    if (!venue) throw new DomainError('NOT_FOUND', { detail: 'Theatre not found.' });
  }
}
