import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  adminUserQuerySchema,
  assignStaffSchema,
  pageQuerySchema,
  updateAdminUserSchema,
  type AdminUserBookingsPage,
  type AdminUserDetail,
  type AdminUserPage,
  type AssignStaffRequest,
  type UpdateAdminUserRequest,
} from '@theatre-buddy/contracts';
import type { z } from 'zod';
import { Roles } from '../../../platform/auth/decorators.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { Actor } from '../../audit/audit.service.js';
import { AdminUsersRepository } from './admin-users.repo.js';
import { AdminUsersService } from './admin-users.service.js';

const userId = () => Param('userId', UuidParamPipe);

/** User management for platform admins (docs/04 §11). Every write is audited. */
@Controller('admin/users')
@Roles('PLATFORM_ADMIN')
export class AdminUsersController {
  constructor(
    private readonly repo: AdminUsersRepository,
    private readonly service: AdminUsersService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(adminUserQuerySchema)) query: z.infer<typeof adminUserQuerySchema>,
  ): Promise<AdminUserPage> {
    return this.repo.list(query);
  }

  @Get(':userId')
  async detail(@userId() id: string): Promise<AdminUserDetail> {
    const user = await this.repo.detail(id);
    if (!user) throw new DomainError('NOT_FOUND', { detail: 'User not found.' });
    return user;
  }

  @Get(':userId/bookings')
  async bookings(
    @userId() id: string,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: z.infer<typeof pageQuerySchema>,
  ): Promise<AdminUserBookingsPage> {
    if (!(await this.repo.exists(id))) {
      throw new DomainError('NOT_FOUND', { detail: 'User not found.' });
    }
    return this.repo.bookings(id, query);
  }

  /** Returns the updated user, so the page can show the new state without a second request. */
  @Patch(':userId')
  async update(
    @Actor() actor: Actor,
    @userId() id: string,
    @Body(new ZodValidationPipe(updateAdminUserSchema)) body: UpdateAdminUserRequest,
  ): Promise<AdminUserDetail> {
    await this.service.update(actor, id, body);
    return this.detail(id);
  }

  @Post(':userId/staff-roles')
  assignStaff(
    @Actor() actor: Actor,
    @userId() id: string,
    @Body(new ZodValidationPipe(assignStaffSchema)) body: AssignStaffRequest,
  ): Promise<{ id: string }> {
    return this.service.assignStaff(actor, id, body);
  }

  @Delete(':userId/staff-roles/:assignmentId')
  @HttpCode(204)
  unassignStaff(
    @Actor() actor: Actor,
    @userId() id: string,
    @Param('assignmentId', UuidParamPipe) assignmentId: string,
  ): Promise<void> {
    return this.service.unassignStaff(actor, id, assignmentId);
  }
}
