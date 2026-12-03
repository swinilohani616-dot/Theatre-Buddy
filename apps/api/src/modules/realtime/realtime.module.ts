import { Module } from '@nestjs/common';
import { LiveEventsListener } from './live-events.listener.js';
import { LiveGateway } from './live.gateway.js';

/** Socket.IO fan-out of seat and hold events (docs/02 §5, docs/04 §12). */
@Module({ providers: [LiveGateway, LiveEventsListener] })
export class RealtimeModule {}
