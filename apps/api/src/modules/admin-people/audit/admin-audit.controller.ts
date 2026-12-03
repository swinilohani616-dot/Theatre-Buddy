import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  auditQuerySchema,
  type AuditDetail,
  type AuditFacets,
  type AuditPage,
} from '@theatre-buddy/contracts';
import type { z } from 'zod';
import { Roles } from '../../../platform/auth/decorators.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { BIGINT_KEY } from '../shared/paging.js';
import { AuditLogRepository } from './audit-log.repo.js';

/** The audit trail for platform admins (docs/04 §11 `GET /admin/audit-logs`). */
@Controller('admin/audit-logs')
@Roles('PLATFORM_ADMIN')
export class AdminAuditController {
  constructor(private readonly repo: AuditLogRepository) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(auditQuerySchema)) query: z.infer<typeof auditQuerySchema>,
  ): Promise<AuditPage> {
    return this.repo.list(query);
  }

  @Get('facets')
  facets(): Promise<AuditFacets> {
    return this.repo.facets();
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<AuditDetail> {
    const row = BIGINT_KEY.test(id) ? await this.repo.detail(id) : undefined;
    if (!row) throw new DomainError('NOT_FOUND', { detail: 'Audit entry not found.' });
    return row;
  }
}
