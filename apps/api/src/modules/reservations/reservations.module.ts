import { Module } from '@nestjs/common';
import { HoldsController } from './http/holds.controller.js';

/**
 * The reservation engine (docs/07): seat holds now, bookings in Phase 7. Use cases are plain
 * functions over the PostgreSQL pool (see `index.ts` for the public facade); the worker
 * process runs the sweeper and invariant checker from `jobs/`.
 */
@Module({ controllers: [HoldsController] })
export class ReservationsModule {}
