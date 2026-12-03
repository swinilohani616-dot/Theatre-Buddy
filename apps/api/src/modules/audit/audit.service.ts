import {
  createParamDecorator,
  type ExecutionContext,
  Global,
  Injectable,
  Module,
} from '@nestjs/common';
import { auditLogs } from '../../../database/schema/index.js';
import type { RequestWithUser } from '../../platform/auth/decorators.js';
import type { AuthUser } from '../../platform/auth/token.service.js';
import type { DbOrTx } from '../../platform/database/database.js';
import { DomainError } from '../../platform/http/domain-error.js';

/** Who did something, from where: captured once per request by @Actor(). */
export interface Actor {
  user: AuthUser;
  requestId: string | undefined;
  ip: string | undefined;
}

/** Controller parameter decorator: the signed-in user plus request metadata for auditing. */
export const Actor = createParamDecorator((_data: unknown, ctx: ExecutionContext): Actor => {
  const request = ctx.switchToHttp().getRequest<RequestWithUser & { id?: unknown }>();
  if (!request.user) throw new DomainError('UNAUTHENTICATED');
  return {
    user: request.user,
    requestId: typeof request.id === 'string' ? request.id : undefined,
    ip: request.ip,
  };
});

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

/**
 * Append-only audit trail (docs/03 §8). Always called with the transaction that makes the
 * change, so the change and its audit record commit or roll back together.
 */
@Injectable()
export class AuditService {
  async record(db: DbOrTx, actor: Actor, entry: AuditEntry): Promise<void> {
    await db.insert(auditLogs).values({
      actorUserId: actor.user.id,
      actorType: 'USER',
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: entry.before ?? null,
      after: entry.after ?? null,
      requestId: actor.requestId ?? null,
      ip: actor.ip ?? null,
    });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
