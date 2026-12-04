import { Module, type DynamicModule } from '@nestjs/common';
import { AdminPeopleModule } from './modules/admin-people/admin-people.module.js';
import { AuditModule } from './modules/audit/audit.service.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { DiscoveryModule } from './modules/discovery/discovery.module.js';
import { GroupSeatingModule } from './modules/group-seating/group-seating.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { LayoutsModule } from './modules/layouts/layouts.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { ReservationsModule } from './modules/reservations/index.js';
import { ShowsModule } from './modules/shows/shows.module.js';
import { AuthPlatformModule } from './platform/auth/auth-platform.module.js';
import type { AppConfig } from './platform/config/config.schema.js';
import { ConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { HealthModule } from './platform/health/health.module.js';
import { LoggingModule } from './platform/logging/logging.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { TicketingModule } from './modules/ticketing/ticketing.module.js';
import { AdminVenuesModule } from './modules/admin-venues/admin-venues.module.js';
import { AdminOperationsModule } from './modules/admin-operations/admin-operations.module.js';

/**
 * Root module of the API process. Business modules (identity, catalog, shows, …)
 * are added here phase by phase; see docs/02 §3 for their boundaries.
 */
@Module({})
export class AppModule {
  /**
   * `realtime: false` leaves out the Socket.IO gateway and its LISTEN connection (serverless
   * hosting, where no process stays up to hold them); the web app then polls seat states.
   */
  static forRoot(config: AppConfig, options: { realtime?: boolean } = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggingModule,
        DatabaseModule.forRoot('theatre-buddy-api'),
        AuthPlatformModule,
        HealthModule,
        AuditModule,
        IdentityModule,
        CatalogModule,
        ShowsModule,
        LayoutsModule,
        GroupSeatingModule,
        DiscoveryModule,
        ReservationsModule,
        ...(options.realtime === false ? [] : [RealtimeModule]),
        PaymentsModule,
        TicketingModule,
        NotificationsModule,
        BookingsModule,
        AdminPeopleModule,
        AdminVenuesModule,
        AdminOperationsModule,
      ],
    };
  }
}
