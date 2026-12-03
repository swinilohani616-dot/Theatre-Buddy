import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminCoupon,
  AdminCouponPage,
  CouponStatus,
  CreateCouponRequest,
  couponQuerySchema,
  UpdateCouponRequest,
} from '@theatre-buddy/contracts';
import { eq, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { coupons, events, venues } from '../../../../database/schema/index.js';
import { DB } from '../../../platform/database/database.module.js';
import type { Database, DbOrTx } from '../../../platform/database/database.js';
import { isPgError, PG } from '../../../platform/database/pg-errors.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { type Actor, AuditService } from '../../audit/audit.service.js';
import { decodeCursor, iso, likePattern, toIso, toPage, UUID_KEY } from '../shared/paging.js';
import { fromStoredDiscount, toStoredDiscount } from './coupon-rules.js';

type CouponRow = typeof coupons.$inferSelect;
type CouponQuery = z.infer<typeof couponQuerySchema>;

interface CouponListRow {
  id: string;
  code: string;
  description: string | null;
  discount_type: 'PERCENT' | 'FLAT';
  discount_value: string;
  max_discount_minor: string | null;
  min_order_minor: string | null;
  valid_from: string | null;
  valid_until: string | null;
  usage_limit_total: number | null;
  usage_limit_per_user: number | null;
  venue_id: string | null;
  venue_name: string | null;
  event_id: string | null;
  event_title: string | null;
  status: CouponStatus;
  created_at: string;
  updated_at: string;
  reserved: number;
  redeemed: number;
  released: number;
}

const num = (value: string | null) => (value === null ? null : Number(value));

function toDto(row: CouponListRow): AdminCoupon {
  return {
    id: row.id,
    code: row.code,
    description: row.description,
    discount: fromStoredDiscount({
      discountType: row.discount_type,
      discountValue: Number(row.discount_value),
      maxDiscountMinor: num(row.max_discount_minor),
    }),
    minOrderMinor: num(row.min_order_minor),
    validFrom: iso(row.valid_from),
    validUntil: iso(row.valid_until),
    usageLimitTotal: row.usage_limit_total,
    usageLimitPerUser: row.usage_limit_per_user,
    venue: row.venue_id ? { id: row.venue_id, name: row.venue_name ?? '' } : null,
    event: row.event_id ? { id: row.event_id, title: row.event_title ?? '' } : null,
    status: row.status,
    usage: { reserved: row.reserved, redeemed: row.redeemed, released: row.released },
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

/** Coupons with their theatre/movie names and usage counted from `coupon_redemptions`. */
const SELECT = sql`
  SELECT c.id, c.code::text AS code, c.description, c.discount_type::text AS discount_type,
         c.discount_value, c.max_discount_minor, c.min_order_minor, c.valid_from, c.valid_until,
         c.usage_limit_total, c.usage_limit_per_user, c.venue_id, v.name AS venue_name,
         c.event_id, e.title AS event_title, c.status::text AS status, c.created_at, c.updated_at,
         coalesce(r.reserved, 0)::int AS reserved, coalesce(r.redeemed, 0)::int AS redeemed,
         coalesce(r.released, 0)::int AS released
  FROM coupons c
  LEFT JOIN venues v ON v.id = c.venue_id
  LEFT JOIN events e ON e.id = c.event_id
  LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE status = 'RESERVED') AS reserved,
           count(*) FILTER (WHERE status = 'REDEEMED') AS redeemed,
           count(*) FILTER (WHERE status = 'RELEASED') AS released
    FROM coupon_redemptions WHERE coupon_id = c.id
  ) r ON true`;

/** The audited snapshot of a coupon: its stored settings, without usage counts. */
function snapshot(row: CouponRow) {
  return {
    code: row.code,
    description: row.description,
    discount: fromStoredDiscount(row),
    minOrderMinor: row.minOrderMinor,
    validFrom: iso(row.validFrom),
    validUntil: iso(row.validUntil),
    usageLimitTotal: row.usageLimitTotal,
    usageLimitPerUser: row.usageLimitPerUser,
    venueId: row.venueId,
    eventId: row.eventId,
    status: row.status,
  };
}

function translateCouponError(error: unknown): never {
  if (isPgError(error, PG.UNIQUE_VIOLATION, 'coupons_code_unique')) {
    throw new DomainError('NAME_TAKEN', {
      detail: 'Another coupon already uses this code.',
      fields: [{ path: 'code', message: 'Another coupon already uses this code' }],
    });
  }
  throw error;
}

/**
 * Coupon administration (docs/04 §11 `CRUD /admin/coupons`). Validation is the contracts'
 * `createCouponSchema`, which mirrors the pricing rules checkout applies; this service adds
 * the checks that need the database (scope exists, merged window on update) and audits
 * every write. Coupons are never deleted: redemptions and bookings reference them, so
 * "delete" is deactivation (`status: INACTIVE`).
 */
@Injectable()
export class AdminCouponsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async list(query: CouponQuery): Promise<AdminCouponPage> {
    const after = decodeCursor(query.cursor, UUID_KEY);
    const where: SQL[] = [];
    if (query.q) where.push(sql`c.code::text ILIKE ${likePattern(query.q)}`);
    if (query.status) where.push(sql`c.status = ${query.status}`);
    if (after) where.push(sql`c.id < ${after}`);
    const result = await this.db.execute(sql`
      ${SELECT}
      ${where.length > 0 ? sql`WHERE ${sql.join(where, sql` AND `)}` : sql``}
      ORDER BY c.id DESC LIMIT ${query.limit + 1}`);
    const page = toPage(result.rows as unknown as CouponListRow[], query.limit, (r) => r.id);
    return { items: page.items.map(toDto), nextCursor: page.nextCursor };
  }

  async get(id: string, db: DbOrTx = this.db): Promise<AdminCoupon> {
    const result = await db.execute(sql`${SELECT} WHERE c.id = ${id}`);
    const row = result.rows[0] as unknown as CouponListRow | undefined;
    if (!row) throw new DomainError('NOT_FOUND', { detail: 'Coupon not found.' });
    return toDto(row);
  }

  async create(actor: Actor, input: CreateCouponRequest): Promise<AdminCoupon> {
    try {
      return await this.db.transaction(async (tx) => {
        await this.assertScopeExists(tx, input.venueId, input.eventId);
        const [row] = await tx
          .insert(coupons)
          .values({
            code: input.code,
            description: input.description || null,
            ...toStoredDiscount(input.discount),
            minOrderMinor: input.minOrderMinor,
            validFrom: input.validFrom ? new Date(input.validFrom) : null,
            validUntil: input.validUntil ? new Date(input.validUntil) : null,
            usageLimitTotal: input.usageLimitTotal,
            usageLimitPerUser: input.usageLimitPerUser,
            venueId: input.venueId,
            eventId: input.eventId,
            status: input.status,
          })
          .returning();
        await this.audit.record(tx, actor, {
          action: 'coupon.create',
          entityType: 'coupon',
          entityId: row!.id,
          after: snapshot(row!),
        });
        return this.get(row!.id, tx);
      });
    } catch (error) {
      if (error instanceof DomainError) throw error;
      translateCouponError(error);
    }
  }

  /**
   * Applies a partial update. The row is locked so the before/after snapshot is exact, and
   * a checkout using the coupon at the same moment (which also locks it) sees either the old
   * or the new rules, never a mix.
   */
  async update(actor: Actor, id: string, input: UpdateCouponRequest): Promise<AdminCoupon> {
    try {
      return await this.db.transaction(async (tx) => {
        const [before] = await tx.select().from(coupons).where(eq(coupons.id, id)).for('update');
        if (!before) throw new DomainError('NOT_FOUND', { detail: 'Coupon not found.' });

        const values: Partial<typeof coupons.$inferInsert> = {};
        if (input.code !== undefined) values.code = input.code;
        if (input.description !== undefined) values.description = input.description || null;
        if (input.discount !== undefined) Object.assign(values, toStoredDiscount(input.discount));
        if (input.minOrderMinor !== undefined) values.minOrderMinor = input.minOrderMinor;
        if (input.validFrom !== undefined) {
          values.validFrom = input.validFrom ? new Date(input.validFrom) : null;
        }
        if (input.validUntil !== undefined) {
          values.validUntil = input.validUntil ? new Date(input.validUntil) : null;
        }
        if (input.usageLimitTotal !== undefined) values.usageLimitTotal = input.usageLimitTotal;
        if (input.usageLimitPerUser !== undefined) {
          values.usageLimitPerUser = input.usageLimitPerUser;
        }
        if (input.venueId !== undefined) values.venueId = input.venueId;
        if (input.eventId !== undefined) values.eventId = input.eventId;
        if (input.status !== undefined) values.status = input.status;

        // The schema checks the window within one request; the merged coupon must hold too.
        const from = values.validFrom !== undefined ? values.validFrom : before.validFrom;
        const until = values.validUntil !== undefined ? values.validUntil : before.validUntil;
        if (from && until && until <= from) {
          throw new DomainError('VALIDATION_FAILED', {
            fields: [{ path: 'validUntil', message: 'The end must be after the start' }],
          });
        }
        await this.assertScopeExists(tx, input.venueId ?? null, input.eventId ?? null);

        const [after] = await tx.update(coupons).set(values).where(eq(coupons.id, id)).returning();
        await this.audit.record(tx, actor, {
          action:
            input.status && input.status !== before.status
              ? input.status === 'INACTIVE'
                ? 'coupon.deactivate'
                : 'coupon.activate'
              : 'coupon.update',
          entityType: 'coupon',
          entityId: id,
          before: snapshot(before),
          after: snapshot(after!),
        });
        return this.get(id, tx);
      });
    } catch (error) {
      if (error instanceof DomainError) throw error;
      translateCouponError(error);
    }
  }

  private async assertScopeExists(
    tx: DbOrTx,
    venueId: string | null,
    eventId: string | null,
  ): Promise<void> {
    if (venueId) {
      const [venue] = await tx.select({ id: venues.id }).from(venues).where(eq(venues.id, venueId));
      if (!venue) {
        throw new DomainError('VALIDATION_FAILED', {
          fields: [{ path: 'venueId', message: 'This theatre does not exist' }],
        });
      }
    }
    if (eventId) {
      const [event] = await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId));
      if (!event) {
        throw new DomainError('VALIDATION_FAILED', {
          fields: [{ path: 'eventId', message: 'This movie does not exist' }],
        });
      }
    }
  }
}
