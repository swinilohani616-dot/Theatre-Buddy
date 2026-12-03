import { sql } from 'drizzle-orm';
import { check, pgEnum, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';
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
    ...timestamps,
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check('users_phone_e164', sql`${t.phone} ~ '^\\+[1-9][0-9]{6,14}$'`),
    check('users_full_name_not_blank', sql`length(trim(${t.fullName})) > 0`),
  ],
);
