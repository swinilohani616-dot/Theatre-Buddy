import { Module, type DynamicModule } from '@nestjs/common';
import type { AppConfig } from './platform/config/config.schema.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { HealthModule } from './platform/health/health.module.js';
import { LoggingModule } from './platform/logging/logging.module.js';

/**
 * Root module of the API process. Business modules (identity, catalog, shows, …)
 * are added here phase by phase; see docs/02 §3 for their boundaries.
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggingModule,
        DatabaseModule.forRoot('theatre-buddy-api'),
        HealthModule,
      ],
    };
  }
}
