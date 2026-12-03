import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  char,
  check,
  index,
  inet,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { venues } from './catalog.js';
import { citext, timestamps, uuidv7Pk } from './columns.js';

export const userRole = pgEnum('user_role', ['CUSTOMER', 'STAFF', 'PLATFORM_ADMIN']);
export const userStatus = pgEnum('user_status', ['ACTIVE', 'SUSPENDED', 'DELETED']);

/** docs/03 §3. Admins are users with a role, not a separate table (ADR-010). */
export const users = pgTable(
  'users',
  {
    id: uuidv7Pk(),
    email: citext().notNull().unique(),
    phone: varchar({ length: 20 }).unique(),
    /** argon2id hash; null for social-only accounts. */
    passwordHash: text(),
    fullName: varchar({ length: 120 }).notNull(),
    role: userRole().notNull().default('CUSTOMER'),
    status: userStatus().notNull().default('ACTIVE'),
    emailVerifiedAt: timestamp({ withTimezone: true }),
    lastLoginAt: timestamp({ withTimezone: true }),
    /** Consecutive failed logins; reset on success. Drives temporary lockout (docs/08 §1). */
    failedLoginCount: integer().notNull().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
    ...timestamps,
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check('users_phone_e164', sql`${t.phone} ~ '^\\+[1-9][0-9]{6,14}$'`),
    check('users_full_name_not_blank', sql`length(trim(${t.fullName})) > 0`),
    check('users_failed_login_count_non_negative', sql`${t.failedLoginCount} >= 0`),
  ],
);

/**
 * One row per issued refresh token (stored only as a SHA-256 hash). Tokens rotate on
 * every use; all rotations of one login share a `familyId`, so reuse of an old token
 * can revoke the whole family (docs/08 §1).
 */
export const refreshSessions = pgTable(
  'refresh_sessions',
  {
    id: uuidv7Pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid().notNull(),
    tokenHash: char({ length: 64 }).notNull().unique(),
    userAgent: varchar({ length: 300 }),
    ip: inet(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    /** Set when this token was exchanged for a newer one. */
    rotatedAt: timestamp({ withTimezone: true }),
    replacedById: uuid().references((): AnyPgColumn => refreshSessions.id, {
      onDelete: 'set null',
    }),
    revokedAt: timestamp({ withTimezone: true }),
    revokeReason: varchar({ length: 30 }),
  },
  (t) => [
    index('refresh_sessions_user_idx').on(t.userId),
    index('refresh_sessions_family_idx').on(t.familyId),
  ],
);

export const staffRole = pgEnum('staff_role', ['VENUE_MANAGER', 'BOX_OFFICE', 'SCANNER']);

/** Venue-scoped staff permissions. PLATFORM_ADMIN (users.role) needs no rows here. */
export const venueStaffRoles = pgTable(
  'venue_staff_roles',
  {
    id: uuidv7Pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    venueId: uuid()
      .notNull()
      .references(() => venues.id, { onDelete: 'cascade' }),
    role: staffRole().notNull(),
    grantedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    unique('venue_staff_roles_unique').on(t.userId, t.venueId, t.role),
    index('venue_staff_roles_venue_idx').on(t.venueId),
  ],
);
