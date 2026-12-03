import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { AdminCatalogController } from './admin-catalog.controller.js';
import { CatalogService } from './catalog.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [AdminCatalogController],
  providers: [CatalogService],
})
export class CatalogModule {}
