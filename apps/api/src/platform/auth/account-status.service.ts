import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { users } from '../../../database/schema/index.js';
import { DB } from '../database/database.module.js';
import type { Database } from '../database/database.js';
import { DomainError } from '../http/domain-error.js';
import type { AuthUser } from './token.service.js';

/**
 * Checks a verified access token against the account's current state (Phase 8C).
 *
 * Access tokens are stateless JWTs that live for 15 minutes, so on their own they would keep
 * working after an admin suspends an account or changes its role. The AuthGuard therefore
 * reads the account row (a primary-key lookup) on every authenticated request:
 * - a suspended account is refused at once with `ACCOUNT_SUSPENDED`;
 * - a deleted or unknown account is `UNAUTHENTICATED`;
 * - the role always comes from the database, so a demotion or promotion applies to the very
 *   next request rather than when the token expires.
 * Suspension also revokes every refresh session, so no new access token can be obtained.
 */
@Injectable()
export class AccountStatusService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async resolve(tokenUser: AuthUser): Promise<AuthUser> {
    const [row] = await this.db
      .select({ role: users.role, status: users.status })
      .from(users)
      .where(eq(users.id, tokenUser.id));
    if (!row || row.status === 'DELETED') {
      throw new DomainError('UNAUTHENTICATED', { detail: 'This account no longer exists.' });
    }
    if (row.status === 'SUSPENDED') {
      throw new DomainError('ACCOUNT_SUSPENDED', {
        detail: 'This account has been suspended. Contact support if you think this is a mistake.',
      });
    }
    return row.role === tokenUser.role ? tokenUser : { ...tokenUser, role: row.role };
  }
}
