import { Body, Controller, Get, Patch } from '@nestjs/common';
import {
  updateProfileSchema,
  type UpdateProfileRequest,
  type User,
} from '@theatre-buddy/contracts';
import { CurrentUser } from '../../platform/auth/decorators.js';
import type { AuthUser } from '../../platform/auth/token.service.js';
import { DomainError } from '../../platform/http/domain-error.js';
import { ZodValidationPipe } from '../../platform/http/zod-validation.pipe.js';
import { toUserDto, UsersRepository } from './users.repository.js';

/** The signed-in user's own profile (docs/04 §3). */
@Controller('me')
export class MeController {
  constructor(private readonly users: UsersRepository) {}

  @Get()
  async get(@CurrentUser() caller: AuthUser): Promise<User> {
    const user = await this.users.findById(caller.id);
    // The account was deleted after the access token was issued.
    if (!user) throw new DomainError('UNAUTHENTICATED');
    return toUserDto(user);
  }

  @Patch()
  async update(
    @CurrentUser() caller: AuthUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileRequest,
  ): Promise<User> {
    return toUserDto(await this.users.updateProfile(caller.id, body));
  }
}
