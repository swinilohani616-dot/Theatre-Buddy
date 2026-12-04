import type pg from 'pg';
import {
  sendQueuedConfirmationEmails,
  type EmailJobDeps,
} from './modules/notifications/application/confirmation-email.job.js';
import type { PaymentDeps } from './modules/payments/application/record-payment-status.js';
import { expireOverdueBookings } from './modules/payments/application/reconciliation.js';
import { drainWebhookInbox } from './modules/payments/application/webhooks.js';
import { LIVE_EVENTS_CHANNEL } from './modules/realtime/live-message.js';
import { sweepExpiredHolds } from './modules/reservations/index.js';
import type { LogSink } from './platform/logging/log-sink.js';
import { purgePublishedOutbox, relayOutbox } from './platform/outbox/outbox-relay.js';
import { WORKER_LEADER_LOCK_KEY } from './worker-runtime.js';

export interface DemoJobsDeps {
  pool: pg.Pool;
  payments: PaymentDeps;
  email: EmailJobDeps;
  logger: LogSink;
}

/**
 * The worker's jobs, run on demand by API requests: for demo hosting where no process stays
 * up (serverless functions). In a demo every state change starts with a visitor's request,
 * so running the jobs just before requests keeps bookings moving: paid bookings confirm,
 * expired holds and unpaid bookings are released, confirmation emails go out.
 *
 * Throttled per instance, and serialised across instances with the worker's own leader lock,
 * so a tick never overlaps another tick or a real worker (which then simply does the work).
 */
export class DemoJobs {
  private lastStarted = 0;
  private running: Promise<void> | undefined;
  private ticks = 0;

  constructor(
    private readonly deps: DemoJobsDeps,
    private readonly minIntervalMs = 3_000,
  ) {}

  /** Runs a tick unless one ran recently; resolves when it is done. Never throws. */
  run(): Promise<void> {
    if (this.running) return this.running;
    if (Date.now() - this.lastStarted < this.minIntervalMs) return Promise.resolve();
    this.lastStarted = Date.now();
    this.running = this.tick().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async tick(): Promise<void> {
    const { pool, logger } = this.deps;
    let client: pg.PoolClient | undefined;
    try {
      client = await pool.connect();
      const lock = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [
        WORKER_LEADER_LOCK_KEY.toString(),
      ]);
      if (!lock.rows[0]?.ok) return; // another instance (or a worker) is on it
      try {
        await this.step('hold-sweeper', () => sweepExpiredHolds(pool));
        await this.step('webhook-inbox', () => drainWebhookInbox(this.deps.payments));
        await this.step('booking-expiry', () => expireOverdueBookings(this.deps.payments));
        await this.step('confirmation-email', () => sendQueuedConfirmationEmails(this.deps.email));
        await this.step('outbox-relay', () => relayOutbox(pool, LIVE_EVENTS_CHANNEL));
        if (++this.ticks % 200 === 0) {
          await this.step('outbox-retention', () => purgePublishedOutbox(pool));
        }
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [WORKER_LEADER_LOCK_KEY.toString()]);
      }
    } catch (error) {
      logger.error({ err: error }, 'Demo jobs tick failed');
    } finally {
      client?.release();
    }
  }

  private async step(name: string, job: () => Promise<unknown>): Promise<void> {
    try {
      await job();
    } catch (error) {
      this.deps.logger.error({ err: error, job: name }, `Demo job ${name} failed`);
    }
  }
}
