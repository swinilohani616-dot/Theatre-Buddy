import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { AdminShowsController } from './admin-shows.controller.js';
import { ShowsService } from './shows.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [AdminShowsController],
  providers: [ShowsService],
  exports: [ShowsService],
})
export class ShowsModule {}
