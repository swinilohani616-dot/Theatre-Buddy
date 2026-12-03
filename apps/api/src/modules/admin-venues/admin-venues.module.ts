import { Module } from '@nestjs/common';
import { AdminVenuesService } from './application/admin-venues.service.js';
import { AdminVenuesController } from './http/admin-venues.controller.js';
import { AdminVenuesRepository } from './infrastructure/admin-venues.repo.js';
import { OverviewRepository } from './infrastructure/overview.repo.js';

/**
 * Phase 8A admin reads: overview, theatres, halls, layout versions and dry-run layout
 * validation. Read-only: theatre and layout writes live in the catalog and layouts modules.
 */
@Module({
  controllers: [AdminVenuesController],
  providers: [AdminVenuesService, AdminVenuesRepository, OverviewRepository],
})
export class AdminVenuesModule {}
