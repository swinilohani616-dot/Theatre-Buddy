import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AdminUserStatus,
  AssignStaffRequest,
  UpdateAdminUserRequest,
  UserRole,
} from '@theatre-buddy/contracts';
import { and, asc, eq, ne } from 'drizzle-orm';
import { users, venueStaffRoles, venues } from '../../../../database/schema/index.js';
import { DB } from '../../../platform/database/database.module.js';
import type { Database, Transaction } from '../../../platform/database/database.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { type Actor, AuditService } from '../../audit/audit.service.js';
import { SessionsRepository } from '../../identity/sessions.repository.js';
import { userChangeViolation, type UserState } from './user-change-rules.js';

const VIOLATION_DETAIL = {
  CANNOT_CHANGE_OWN_ACCOUNT:
    'You cannot change your own role or suspend yourself. Ask another platform admin.',
  LAST_PLATFORM_ADMIN:
    'This is the only active platform admin. Make someone else a platform admin first.',
} as const;

/** Write side of admin user management: role, status and theatre staff assignments. */
@Injectable()
export class AdminUsersService {
  private readonly logger = new Logger('AdminUsers');

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly sessions: SessionsRepository,
  ) {}

  /**
   * Changes a user's role and/or status (docs/04 §11).
   *
   * Concurrency: the rows of every active platform admin are locked (in id order, so two
   * requests cannot deadlock) before the safety rules are checked, and the change is applied
   * in the same transaction. Two admins demoting each other at once therefore run one after
   * the other: the second sees the first's change and is refused.
   */
  async update(actor: Actor, userId: string, change: UpdateAdminUserRequest): Promise<void> {
    await this.db.transaction(async (tx) => {
      const admins = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'PLATFORM_ADMIN'), eq(users.status, 'ACTIVE')))
        .orderBy(asc(users.id))
        .for('update');
      // The guard read the actor's role before this transaction; a concurrent request may
      // have demoted or suspended them since.
      if (!admins.some((a) => a.id === actor.user.id)) {
        throw new DomainError('FORBIDDEN', { detail: 'You are no longer a platform admin.' });
      }

      const target = await this.lockUser(tx, userId);
      const violation = userChangeViolation({
        actorId: actor.user.id,
        target,
        change,
        activeAdminCount: admins.length,
      });
      if (violation) {
        throw new DomainError(violation, { detail: VIOLATION_DETAIL[violation] });
      }

      const role = change.role ?? target.role;
      const status = change.status ?? target.status;
      if (role === target.role && status === target.status) return;
      await tx.update(users).set({ role, status }).where(eq(users.id, userId));

      if (role !== target.role) {
        await this.audit.record(tx, actor, {
          action: 'user.role.change',
          entityType: 'user',
          entityId: userId,
          before: { role: target.role },
          after: { role },
        });
      }
      if (status !== target.status) {
        if (status === 'SUSPENDED') {
          // Refresh tokens stop working now; access tokens are refused by the AuthGuard's
          // account check on their next use.
          await this.sessions.revokeAllForUser(userId, 'ACCOUNT_SUSPENDED', tx);
        }
        await this.audit.record(tx, actor, {
          action: status === 'SUSPENDED' ? 'user.suspend' : 'user.reactivate',
          entityType: 'user',
          entityId: userId,
          before: { status: target.status },
          after: { status, ...(status === 'SUSPENDED' && { sessionsRevoked: true }) },
        });
      }
      this.logger.log({ userId, by: actor.user.id, role, status }, 'User changed by admin');
    });
  }

  /**
   * Makes a user staff at a theatre with a venue role. A customer account is promoted to
   * STAFF in the same transaction (as `POST /admin/venues/{id}/staff` does). Assigning a
   * role the user already has is a no-op that returns the existing assignment.
   */
  async assignStaff(
    actor: Actor,
    userId: string,
    input: AssignStaffRequest,
  ): Promise<{ id: string }> {
    return this.db.transaction(async (tx) => {
      const target = await this.lockUser(tx, userId);
      if (target.role === 'PLATFORM_ADMIN') {
        throw new DomainError('VALIDATION_FAILED', {
          detail: 'Platform admins already manage every theatre.',
          fields: [{ path: 'role', message: 'Platform admins already manage every theatre' }],
        });
      }
      const [venue] = await tx
        .select({ id: venues.id, name: venues.name })
        .from(venues)
        .where(eq(venues.id, input.venueId));
      if (!venue) {
        throw new DomainError('VALIDATION_FAILED', {
          fields: [{ path: 'venueId', message: 'This theatre does not exist' }],
        });
      }

      const [created] = await tx
        .insert(venueStaffRoles)
        .values({ userId, venueId: venue.id, role: input.role, grantedBy: actor.user.id })
        .onConflictDoNothing({
          target: [venueStaffRoles.userId, venueStaffRoles.venueId, venueStaffRoles.role],
        })
        .returning({ id: venueStaffRoles.id });
      if (!created) {
        const [existing] = await tx
          .select({ id: venueStaffRoles.id })
          .from(venueStaffRoles)
          .where(
            and(
              eq(venueStaffRoles.userId, userId),
              eq(venueStaffRoles.venueId, venue.id),
              eq(venueStaffRoles.role, input.role),
            ),
          );
        return { id: existing!.id };
      }

      const role: UserRole = target.role === 'CUSTOMER' ? 'STAFF' : target.role;
      if (role !== target.role) {
        await tx.update(users).set({ role }).where(eq(users.id, userId));
      }
      await this.audit.record(tx, actor, {
        action: 'user.staff.assign',
        entityType: 'user',
        entityId: userId,
        before: { role: target.role, assignment: null },
        after: {
          role,
          assignment: {
            id: created.id,
            venueId: venue.id,
            venueName: venue.name,
            role: input.role,
          },
        },
      });
      return { id: created.id };
    });
  }

  /** Removes one staff assignment. The account keeps its STAFF role (change it separately). */
  async unassignStaff(actor: Actor, userId: string, assignmentId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [removed] = await tx
        .delete(venueStaffRoles)
        .where(and(eq(venueStaffRoles.id, assignmentId), eq(venueStaffRoles.userId, userId)))
        .returning();
      if (!removed) throw new DomainError('NOT_FOUND', { detail: 'Staff assignment not found.' });
      const [venue] = await tx
        .select({ name: venues.name })
        .from(venues)
        .where(eq(venues.id, removed.venueId));
      await this.audit.record(tx, actor, {
        action: 'user.staff.unassign',
        entityType: 'user',
        entityId: userId,
        before: {
          assignment: {
            id: removed.id,
            venueId: removed.venueId,
            venueName: venue?.name ?? null,
            role: removed.role,
          },
        },
        after: { assignment: null },
      });
    });
  }

  private async lockUser(tx: Transaction, userId: string): Promise<UserState> {
    const [row] = await tx
      .select({ id: users.id, role: users.role, status: users.status })
      .from(users)
      .where(and(eq(users.id, userId), ne(users.status, 'DELETED')))
      .for('update');
    if (!row) throw new DomainError('NOT_FOUND', { detail: 'User not found.' });
    return { ...row, status: row.status as AdminUserStatus };
  }
}
