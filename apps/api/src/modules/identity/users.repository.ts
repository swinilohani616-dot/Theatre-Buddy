import { Inject, Injectable } from '@nestjs/common';
import type { User } from '@theatre-buddy/contracts';
import { and, eq, ne, sql } from 'drizzle-orm';
import { users } from '../../../database/schema/index.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database, DbOrTx } from '../../platform/database/database.js';
import { isPgError, PG } from '../../platform/database/pg-errors.js';
import { DomainError } from '../../platform/http/domain-error.js';

export type UserRow = typeof users.$inferSelect;

/** Failed logins in a row before the account is locked, and for how long (docs/08 §1). */
export const MAX_FAILED_LOGINS = 10;
export const LOCKOUT_MINUTES = 15;

export function toUserDto(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
  };
}

function translateUniqueViolation(error: unknown): never {
  if (isPgError(error, PG.UNIQUE_VIOLATION, 'users_email_unique')) {
    throw new DomainError('EMAIL_TAKEN', {
      fields: [{ path: 'email', message: 'An account with this email already exists' }],
    });
  }
  if (isPgError(error, PG.UNIQUE_VIOLATION, 'users_phone_unique')) {
    throw new DomainError('CONFLICT', {
      detail: 'This phone number is linked to another account.',
      fields: [{ path: 'phone', message: 'This phone number is linked to another account' }],
    });
  }
  throw error;
}

@Injectable()
export class UsersRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Deleted accounts are invisible to sign-in and lookups. Email matching is case-insensitive (citext). */
  async findByEmail(email: string, db: DbOrTx = this.db): Promise<UserRow | undefined> {
    const [row] = await db
      .select()
      .from(users)
      .where(and(eq(users.email, email), ne(users.status, 'DELETED')));
    return row;
  }

  async findById(id: string, db: DbOrTx = this.db): Promise<UserRow | undefined> {
    const [row] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, id), ne(users.status, 'DELETED')));
    return row;
  }

  async create(input: {
    email: string;
    passwordHash: string;
    fullName: string;
    phone?: string | undefined;
  }): Promise<UserRow> {
    try {
      const [row] = await this.db
        .insert(users)
        .values({
          email: input.email,
          passwordHash: input.passwordHash,
          fullName: input.fullName,
          phone: input.phone ?? null,
        })
        .returning();
      return row!;
    } catch (error) {
      translateUniqueViolation(error);
    }
  }

  async updateProfile(
    id: string,
    changes: { fullName?: string | undefined; phone?: string | null | undefined },
  ): Promise<UserRow> {
    const values: Partial<typeof users.$inferInsert> = {};
    if (changes.fullName !== undefined) values.fullName = changes.fullName;
    if (changes.phone !== undefined) values.phone = changes.phone;
    try {
      const [row] = await this.db.update(users).set(values).where(eq(users.id, id)).returning();
      if (!row) throw new DomainError('NOT_FOUND');
      return row;
    } catch (error) {
      if (error instanceof DomainError) throw error;
      translateUniqueViolation(error);
    }
  }

  /**
   * Counts a failed login in a single atomic UPDATE, so concurrent guesses cannot race
   * past the limit. On reaching the limit the account locks and the counter resets.
   * Returns the lock expiry when this failure triggered a lock.
   */
  async recordFailedLogin(id: string): Promise<Date | null> {
    const [row] = await this.db
      .update(users)
      .set({
        failedLoginCount: sql`CASE WHEN ${users.failedLoginCount} + 1 >= ${MAX_FAILED_LOGINS}
                                   THEN 0 ELSE ${users.failedLoginCount} + 1 END`,
        lockedUntil: sql`CASE WHEN ${users.failedLoginCount} + 1 >= ${MAX_FAILED_LOGINS}
                              THEN now() + make_interval(mins => ${LOCKOUT_MINUTES})
                              ELSE ${users.lockedUntil} END`,
      })
      .where(eq(users.id, id))
      .returning({ lockedUntil: users.lockedUntil });
    const lockedUntil = row?.lockedUntil ?? null;
    return lockedUntil && lockedUntil > new Date() ? lockedUntil : null;
  }

  async recordSuccessfulLogin(id: string): Promise<void> {
    await this.db
      .update(users)
      .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: sql`now()` })
      .where(eq(users.id, id));
  }
}
