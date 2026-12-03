import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { refreshSessions } from '../../../database/schema/index.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database, DbOrTx } from '../../platform/database/database.js';

export type SessionRow = typeof refreshSessions.$inferSelect;

export interface ClientMeta {
  userAgent: string | undefined;
  ip: string | undefined;
}

/** Refresh tokens are 256-bit random values; only their SHA-256 hash is stored. */
export function newRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class SessionsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  async create(
    input: {
      userId: string;
      familyId: string;
      tokenHash: string;
      expiresAt: Date;
      meta: ClientMeta;
    },
    db: DbOrTx = this.db,
  ): Promise<SessionRow> {
    const [row] = await db
      .insert(refreshSessions)
      .values({
        userId: input.userId,
        familyId: input.familyId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        userAgent: input.meta.userAgent?.slice(0, 300) ?? null,
        ip: input.meta.ip ?? null,
      })
      .returning();
    return row!;
  }

  /** Locks the session row so two refreshes of the same token are processed one at a time. */
  async findByHashForUpdate(tokenHash: string, db: DbOrTx): Promise<SessionRow | undefined> {
    const [row] = await db
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.tokenHash, tokenHash))
      .for('update');
    return row;
  }

  async findByHash(tokenHash: string): Promise<SessionRow | undefined> {
    const [row] = await this.db
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.tokenHash, tokenHash));
    return row;
  }

  async markRotated(id: string, replacedById: string, db: DbOrTx): Promise<void> {
    await db
      .update(refreshSessions)
      .set({ rotatedAt: new Date(), replacedById })
      .where(and(eq(refreshSessions.id, id), isNull(refreshSessions.rotatedAt)));
  }

  async revokeFamily(familyId: string, reason: string, db: DbOrTx = this.db): Promise<void> {
    await db
      .update(refreshSessions)
      .set({ revokedAt: new Date(), revokeReason: reason })
      .where(and(eq(refreshSessions.familyId, familyId), isNull(refreshSessions.revokedAt)));
  }

  async revokeAllForUser(userId: string, reason: string, db: DbOrTx = this.db): Promise<void> {
    await db
      .update(refreshSessions)
      .set({ revokedAt: new Date(), revokeReason: reason })
      .where(and(eq(refreshSessions.userId, userId), isNull(refreshSessions.revokedAt)));
  }
}
