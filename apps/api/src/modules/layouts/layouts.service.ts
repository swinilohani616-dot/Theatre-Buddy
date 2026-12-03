import { Inject, Injectable } from '@nestjs/common';
import type { LayoutSpec } from '@theatre-buddy/contracts';
import { eq } from 'drizzle-orm';
import { halls } from '../../../database/schema/index.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database } from '../../platform/database/database.js';
import { DomainError } from '../../platform/http/domain-error.js';
import { type Actor, AuditService } from '../audit/audit.service.js';
import { StaffAccessService } from '../identity/staff-access.service.js';
import { createLayoutVersion, publishLayout, type CreatedLayout } from './layout-store.js';
import { LayoutReader } from './layout-reader.js';

@Injectable()
export class LayoutsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly access: StaffAccessService,
    private readonly reader: LayoutReader,
  ) {}

  async create(actor: Actor, hallId: string, spec: LayoutSpec): Promise<CreatedLayout> {
    const [hall] = await this.db.select().from(halls).where(eq(halls.id, hallId));
    if (!hall) throw new DomainError('NOT_FOUND', { detail: 'Hall not found.' });
    await this.access.assertCanManageVenue(actor.user, hall.venueId);
    return this.db.transaction(async (tx) => {
      const created = await createLayoutVersion(tx, {
        hallId,
        venueId: hall.venueId,
        spec,
        createdBy: actor.user.id,
      });
      await this.audit.record(tx, actor, {
        action: 'layout.create',
        entityType: 'layout',
        entityId: created.id,
        after: { hallId, version: created.version, seatCount: created.seatCount },
      });
      return created;
    });
  }

  async publish(actor: Actor, layoutId: string): Promise<{ id: string }> {
    const owner = await this.reader.venueOfLayout(layoutId);
    if (!owner) throw new DomainError('NOT_FOUND', { detail: 'Layout not found.' });
    await this.access.assertCanManageVenue(actor.user, owner.venueId);
    return this.db.transaction(async (tx) => {
      const { hallId } = await publishLayout(tx, layoutId);
      await this.audit.record(tx, actor, {
        action: 'layout.publish',
        entityType: 'layout',
        entityId: layoutId,
        after: { hallId },
      });
      return { id: layoutId };
    });
  }

  /** Any version, drafts included, for theatre managers previewing their work. */
  async preview(actor: Actor, layoutId: string) {
    const owner = await this.reader.venueOfLayout(layoutId);
    if (!owner) throw new DomainError('NOT_FOUND', { detail: 'Layout not found.' });
    await this.access.assertCanManageVenue(actor.user, owner.venueId);
    return (await this.reader.load(layoutId, false))!;
  }
}
