import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { AppConfig } from '../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../platform/config/config.module.js';
import { PgListener } from '../../platform/database/pg-listener.js';
import { LiveGateway } from './live.gateway.js';
import { LIVE_EVENTS_CHANNEL, parseLiveMessage } from './live-message.js';

/**
 * `LISTEN live_events` on a dedicated connection and hands each message to the gateway,
 * which emits it to this instance's Socket.IO rooms (docs/02 §5). After a reconnect, every
 * show room is asked to resync, because notifications sent while disconnected are lost.
 */
@Injectable()
export class LiveEventsListener implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('LiveEventsListener');
  private readonly listener: PgListener;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly gateway: LiveGateway,
  ) {
    this.listener = new PgListener({
      url: config.database.url,
      channel: LIVE_EVENTS_CHANNEL,
      applicationName: 'theatre-buddy-api-live',
      onNotification: (payload) => {
        const message = parseLiveMessage(payload);
        if (message) this.gateway.dispatch(message);
      },
      onReconnect: () => {
        this.logger.warn('Live events connection restored; asking clients to resync');
        void this.gateway.resyncAllShows();
      },
      onError: (error) => this.logger.warn({ err: error }, 'Live events connection error'),
    });
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.listener.start();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.listener.stop();
  }
}
