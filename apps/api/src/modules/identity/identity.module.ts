import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { MeController } from './me.controller.js';
import { PasswordService } from './password.service.js';
import { SessionsRepository } from './sessions.repository.js';
import { StaffAccessService } from './staff-access.service.js';
import { UsersRepository } from './users.repository.js';

@Module({
  controllers: [AuthController, MeController],
  providers: [
    AuthService,
    PasswordService,
    SessionsRepository,
    UsersRepository,
    StaffAccessService,
  ],
  // Public facade for other modules (docs/02 §3).
  exports: [StaffAccessService, UsersRepository, SessionsRepository],
})
export class IdentityModule {}
