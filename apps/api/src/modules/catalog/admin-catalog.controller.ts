import { Body, Controller, Delete, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  createCitySchema,
  createHallSchema,
  createSeatCategorySchema,
  createVenueSchema,
  grantStaffRoleSchema,
  updateCitySchema,
  updateHallSchema,
  updateSeatCategorySchema,
  updateVenueSchema,
} from '@theatre-buddy/contracts';
import type { z } from 'zod';
import { Roles } from '../../platform/auth/decorators.js';
import { UuidParamPipe } from '../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../platform/http/zod-validation.pipe.js';
import { Actor } from '../audit/audit.service.js';
import { CatalogService } from './catalog.service.js';

const body = <T extends z.ZodType>(schema: T) => Body(new ZodValidationPipe(schema));
const id = (name: string) => Param(name, UuidParamPipe);

/**
 * docs/04 §11. Class-level @Roles admits staff and admins; finer venue scoping is checked
 * per action by CatalogService (a manager can only change their own theatre).
 */
@Controller('admin')
@Roles('PLATFORM_ADMIN', 'STAFF')
export class AdminCatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Post('cities')
  @Roles('PLATFORM_ADMIN')
  createCity(
    @Actor() actor: Actor,
    @body(createCitySchema) input: z.infer<typeof createCitySchema>,
  ) {
    return this.catalog.createCity(actor, input);
  }

  @Patch('cities/:cityId')
  @Roles('PLATFORM_ADMIN')
  updateCity(
    @Actor() actor: Actor,
    @id('cityId') cityId: string,
    @body(updateCitySchema) input: z.infer<typeof updateCitySchema>,
  ) {
    return this.catalog.updateCity(actor, cityId, input);
  }

  @Post('venues')
  @Roles('PLATFORM_ADMIN')
  createVenue(
    @Actor() actor: Actor,
    @body(createVenueSchema) input: z.infer<typeof createVenueSchema>,
  ) {
    return this.catalog.createVenue(actor, input);
  }

  @Patch('venues/:venueId')
  updateVenue(
    @Actor() actor: Actor,
    @id('venueId') venueId: string,
    @body(updateVenueSchema) input: z.infer<typeof updateVenueSchema>,
  ) {
    return this.catalog.updateVenue(actor, venueId, input);
  }

  @Post('venues/:venueId/staff')
  @Roles('PLATFORM_ADMIN')
  grantStaff(
    @Actor() actor: Actor,
    @id('venueId') venueId: string,
    @body(grantStaffRoleSchema) input: z.infer<typeof grantStaffRoleSchema>,
  ) {
    return this.catalog.grantStaffRole(actor, venueId, input);
  }

  @Delete('venues/:venueId/staff/:roleId')
  @Roles('PLATFORM_ADMIN')
  @HttpCode(204)
  revokeStaff(@Actor() actor: Actor, @id('venueId') venueId: string, @id('roleId') roleId: string) {
    return this.catalog.revokeStaffRole(actor, venueId, roleId);
  }

  @Post('venues/:venueId/halls')
  createHall(
    @Actor() actor: Actor,
    @id('venueId') venueId: string,
    @body(createHallSchema) input: z.infer<typeof createHallSchema>,
  ) {
    return this.catalog.createHall(actor, venueId, input);
  }

  @Patch('halls/:hallId')
  updateHall(
    @Actor() actor: Actor,
    @id('hallId') hallId: string,
    @body(updateHallSchema) input: z.infer<typeof updateHallSchema>,
  ) {
    return this.catalog.updateHall(actor, hallId, input);
  }

  @Post('venues/:venueId/seat-categories')
  createSeatCategory(
    @Actor() actor: Actor,
    @id('venueId') venueId: string,
    @body(createSeatCategorySchema) input: z.infer<typeof createSeatCategorySchema>,
  ) {
    return this.catalog.createSeatCategory(actor, venueId, input);
  }

  @Patch('seat-categories/:categoryId')
  updateSeatCategory(
    @Actor() actor: Actor,
    @id('categoryId') categoryId: string,
    @body(updateSeatCategorySchema) input: z.infer<typeof updateSeatCategorySchema>,
  ) {
    return this.catalog.updateSeatCategory(actor, categoryId, input);
  }
}
