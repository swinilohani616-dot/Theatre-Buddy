import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { LayoutReader } from './layout-reader.js';
import { LayoutsController } from './layouts.controller.js';
import { LayoutsService } from './layouts.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [LayoutsController],
  providers: [LayoutsService, LayoutReader],
  exports: [LayoutReader],
})
export class LayoutsModule {}
