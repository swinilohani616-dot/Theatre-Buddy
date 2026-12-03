import { z } from 'zod';
import { STAFF_ROLES } from './admin-catalog.js';
import { USER_ROLES } from './auth.js';
import { couponCodeSchema } from './checkout.js';
import { moneySchema } from './money.js';
import { MAX_PAGE_SIZE } from './pagination.js';

/**
 * Phase 8C contracts: platform-admin user management, the audit log viewer and coupons
 * (docs/04 §11). Every endpoint here is for `PLATFORM_ADMIN` only.
 */

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export type AdminUserStatus = (typeof USER_STATUSES)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

const limitSchema = z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25);
const cursorSchema = z.string().min(1).max(200).optional();

// --- Users -----------------------------------------------------------------------

/** `GET /admin/users?q=&role=&status=&cursor=&limit=` */
export const adminUserQuerySchema = z.object({
  /** Matches name or email (case-insensitive substring). */
  q: optionalText(120),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  cursor: cursorSchema,
  limit: limitSchema,
});
export type AdminUserQuery = z.input<typeof adminUserQuerySchema>;

export const adminUserListItemSchema = z.object({
  id: z.string(),
  email: z.string(),
  fullName: z.string(),
  role: z.enum(USER_ROLES),
  status: z.enum(USER_STATUSES),
  createdAt: z.string(),
  lastLoginAt: z.string().nullable(),
  /** Number of theatre staff assignments. */
  staffRoleCount: z.number().int(),
});
export type AdminUserListItem = z.infer<typeof adminUserListItemSchema>;

export const adminUserPageSchema = z.object({
  items: z.array(adminUserListItemSchema),
  nextCursor: z.string().nullable(),
});
export type AdminUserPage = z.infer<typeof adminUserPageSchema>;

export const staffAssignmentSchema = z.object({
  id: z.string(),
  venueId: z.string(),
  venueName: z.string(),
  cityName: z.string(),
  role: z.enum(STAFF_ROLES),
  grantedAt: z.string(),
});
export type StaffAssignment = z.infer<typeof staffAssignmentSchema>;

/** One sign-in (a refresh-session family: the login plus every silent refresh after it). */
export const signInRecordSchema = z.object({
  signedInAt: z.string(),
  lastActiveAt: z.string(),
  userAgent: z.string().nullable(),
  ip: z.string().nullable(),
  /** Still usable: not revoked and not expired. */
  active: z.boolean(),
  revokeReason: z.string().nullable(),
});
export type SignInRecord = z.infer<typeof signInRecordSchema>;

export const adminUserBookingSchema = z.object({
  bookingId: z.string(),
  bookingRef: z.string(),
  status: z.string(),
  total: moneySchema,
  createdAt: z.string(),
  eventTitle: z.string(),
  venueName: z.string(),
  startsAt: z.string(),
  timezone: z.string(),
});
export type AdminUserBooking = z.infer<typeof adminUserBookingSchema>;

export const adminUserDetailSchema = adminUserListItemSchema.extend({
  phone: z.string().nullable(),
  emailVerifiedAt: z.string().nullable(),
  lockedUntil: z.string().nullable(),
  updatedAt: z.string(),
  staffRoles: z.array(staffAssignmentSchema),
  bookings: z.object({
    total: z.number().int(),
    confirmed: z.number().int(),
    recent: z.array(adminUserBookingSchema),
  }),
  signIns: z.array(signInRecordSchema),
  activeSessionCount: z.number().int(),
});
export type AdminUserDetail = z.infer<typeof adminUserDetailSchema>;

export const adminUserBookingsPageSchema = z.object({
  items: z.array(adminUserBookingSchema),
  nextCursor: z.string().nullable(),
});
export type AdminUserBookingsPage = z.infer<typeof adminUserBookingsPageSchema>;

/** `PATCH /admin/users/{id}`: change the role, the status, or both. */
export const updateAdminUserSchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    status: z.enum(USER_STATUSES).optional(),
  })
  .refine((v) => v.role !== undefined || v.status !== undefined, {
    message: 'Nothing to update',
  });
export type UpdateAdminUserRequest = z.infer<typeof updateAdminUserSchema>;

/** `POST /admin/users/{id}/staff-roles` */
export const assignStaffSchema = z.object({
  venueId: z.uuid({ error: 'Choose a theatre' }),
  role: z.enum(STAFF_ROLES),
});
export type AssignStaffRequest = z.infer<typeof assignStaffSchema>;

// --- Lookups (theatre and movie pickers) ------------------------------------------

export const adminLookupsSchema = z.object({
  venues: z.array(z.object({ id: z.string(), name: z.string(), cityName: z.string() })),
  events: z.array(z.object({ id: z.string(), title: z.string(), status: z.string() })),
});
export type AdminLookups = z.infer<typeof adminLookupsSchema>;

// --- Audit log ---------------------------------------------------------------------

const isoDateTime = z.iso.datetime({ offset: true });

/** `GET /admin/audit-logs` */
export const auditQuerySchema = z
  .object({
    actorUserId: z.uuid().optional(),
    /** Matches the actor's email or name (substring). */
    actor: optionalText(120),
    /** Exact action, or a prefix ending in "." (e.g. `user.`). */
    action: optionalText(80),
    entityType: optionalText(40),
    entityId: optionalText(64),
    /** Rows about this theatre or anything inside it (halls, categories, shows, layouts, coupons). */
    venueId: z.uuid().optional(),
    from: isoDateTime.optional(),
    to: isoDateTime.optional(),
    cursor: cursorSchema,
    limit: limitSchema,
  })
  .refine((v) => !v.from || !v.to || Date.parse(v.from) < Date.parse(v.to), {
    message: '"from" must be before "to"',
    path: ['to'],
  });
export type AuditQuery = z.input<typeof auditQuerySchema>;

export const AUDIT_ACTOR_TYPES = ['USER', 'SYSTEM', 'WEBHOOK'] as const;

export const auditActorSchema = z.object({
  id: z.string(),
  email: z.string(),
  fullName: z.string(),
});

export const auditListItemSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  actorType: z.enum(AUDIT_ACTOR_TYPES),
  actor: auditActorSchema.nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  requestId: z.string().nullable(),
  ip: z.string().nullable(),
});
export type AuditListItem = z.infer<typeof auditListItemSchema>;

export const auditPageSchema = z.object({
  items: z.array(auditListItemSchema),
  nextCursor: z.string().nullable(),
});
export type AuditPage = z.infer<typeof auditPageSchema>;

export const auditDetailSchema = auditListItemSchema.extend({
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
});
export type AuditDetail = z.infer<typeof auditDetailSchema>;

export const auditFacetsSchema = z.object({
  actions: z.array(z.string()),
  entityTypes: z.array(z.string()),
});
export type AuditFacets = z.infer<typeof auditFacetsSchema>;

// --- Coupons -----------------------------------------------------------------------

export const COUPON_DISCOUNT_TYPES = ['PERCENT', 'FLAT'] as const;
export const COUPON_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type CouponStatus = (typeof COUPON_STATUSES)[number];

/** Largest amount in minor units that pricing accepts (`Number.isSafeInteger`). */
const minorAmount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positiveMinor = minorAmount.min(1, 'Must be more than zero');
const positiveCount = z.number().int().min(1, 'Must be at least 1').max(2_147_483_647);
const description = z.string().trim().max(200).nullable();

/**
 * The discount, mirroring `CouponDiscount` in the API's pricing module and the database
 * CHECK `coupons_discount_value_range`: PERCENT is 1–10000 basis points (1000 = 10 %) with an
 * optional positive cap; FLAT is a positive amount in minor units and has no cap.
 */
export const couponDiscountSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('PERCENT'),
    percentBps: z
      .number()
      .int('Use whole basis points')
      .min(1, 'At least 0.01 %')
      .max(10_000, 'At most 100 %'),
    maxDiscountMinor: positiveMinor.nullable(),
  }),
  z.object({ type: z.literal('FLAT'), amountMinor: positiveMinor }),
]);
export type CouponDiscountInput = z.infer<typeof couponDiscountSchema>;

const couponFields = {
  code: couponCodeSchema,
  description,
  discount: couponDiscountSchema,
  /** Minimum subtotal (before discount); null for none. */
  minOrderMinor: minorAmount.nullable(),
  /** Inclusive start and exclusive end, like pricing's `couponRejection`. */
  validFrom: isoDateTime.nullable(),
  validUntil: isoDateTime.nullable(),
  usageLimitTotal: positiveCount.nullable(),
  usageLimitPerUser: positiveCount.nullable(),
  /** Theatre scope; null for every theatre. */
  venueId: z.uuid().nullable(),
  /** Movie scope; null for every movie. */
  eventId: z.uuid().nullable(),
};

function windowIsValid(v: { validFrom?: string | null; validUntil?: string | null }): boolean {
  return !v.validFrom || !v.validUntil || Date.parse(v.validUntil) > Date.parse(v.validFrom);
}
const windowMessage = { message: 'The end must be after the start', path: ['validUntil'] };

export const createCouponSchema = z
  .object({ ...couponFields, status: z.enum(COUPON_STATUSES).default('ACTIVE') })
  .refine(windowIsValid, windowMessage);
export type CreateCouponRequest = z.infer<typeof createCouponSchema>;
export type CreateCouponInput = z.input<typeof createCouponSchema>;

/**
 * `PATCH /admin/coupons/{id}`. Any subset; the merged coupon must still be valid (the server
 * re-checks the window against stored values). `status: INACTIVE` deactivates.
 */
export const updateCouponSchema = z
  .object({ ...couponFields, status: z.enum(COUPON_STATUSES) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' })
  .refine(windowIsValid, windowMessage);
export type UpdateCouponRequest = z.infer<typeof updateCouponSchema>;

export const couponQuerySchema = z.object({
  q: optionalText(32),
  status: z.enum(COUPON_STATUSES).optional(),
  cursor: cursorSchema,
  limit: limitSchema,
});
export type CouponQuery = z.input<typeof couponQuerySchema>;

export const couponUsageSchema = z.object({
  /** Checkouts in progress holding a use. */
  reserved: z.number().int(),
  /** Paid bookings. */
  redeemed: z.number().int(),
  /** Uses given back (expired or cancelled before payment). */
  released: z.number().int(),
});
export type CouponUsage = z.infer<typeof couponUsageSchema>;

export const adminCouponSchema = z.object({
  id: z.string(),
  code: z.string(),
  description: z.string().nullable(),
  discount: couponDiscountSchema,
  minOrderMinor: z.number().nullable(),
  validFrom: z.string().nullable(),
  validUntil: z.string().nullable(),
  usageLimitTotal: z.number().nullable(),
  usageLimitPerUser: z.number().nullable(),
  venue: z.object({ id: z.string(), name: z.string() }).nullable(),
  event: z.object({ id: z.string(), title: z.string() }).nullable(),
  status: z.enum(COUPON_STATUSES),
  usage: couponUsageSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AdminCoupon = z.infer<typeof adminCouponSchema>;

export const adminCouponPageSchema = z.object({
  items: z.array(adminCouponSchema),
  nextCursor: z.string().nullable(),
});
export type AdminCouponPage = z.infer<typeof adminCouponPageSchema>;
