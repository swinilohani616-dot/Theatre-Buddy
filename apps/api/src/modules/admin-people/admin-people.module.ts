import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { AdminAuditController } from './audit/admin-audit.controller.js';
import { AuditLogRepository } from './audit/audit-log.repo.js';
import { AdminCouponsController } from './coupons/admin-coupons.controller.js';
import { AdminCouponsService } from './coupons/admin-coupons.service.js';
import { AdminLookupsController } from './lookups.controller.js';
import { AdminUsersController } from './users/admin-users.controller.js';
import { AdminUsersRepository } from './users/admin-users.repo.js';
import { AdminUsersService } from './users/admin-users.service.js';

/**
 * Phase 8C "people and control", platform admins only: user management (role, status,
 * theatre staff assignments), the audit log viewer and coupons (docs/04 §11).
 */
@Module({
  imports: [IdentityModule],
  controllers: [
    AdminUsersController,
    AdminAuditController,
    AdminCouponsController,
    AdminLookupsController,
  ],
  providers: [AdminUsersRepository, AdminUsersService, AuditLogRepository, AdminCouponsService],
})
export class AdminPeopleModule {}
