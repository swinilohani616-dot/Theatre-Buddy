import { createServer, type Server } from 'node:http';
import type pg from 'pg';
import type { Logger } from 'pino';
import {
  sendQueuedConfirmationEmails,
  type EmailJobDeps,
} from './modules/notifications/application/confirmation-email.job.js';
import type { PaymentDeps } from './modules/payments/application/record-payment-status.js';
import {
  expireOverdueBookings,
  reconcileOpenPayments,
} from './modules/payments/application/reconciliation.js';
import { submitDueRefunds } from './modules/payments/application/refunds.js';
import {
  drainWebhookInbox,
  PAYMENT_WEBHOOKS_CHANNEL,
} from './modules/payments/application/webhooks.js';
import { LIVE_EVENTS_CHANNEL } from './modules/realtime/live-message.js';
import { processShowCancellations } from './modules/admin-operations/application/show-cancellation.js';
import {
  findInvariantViolations,
  sweepExpiredHolds,
  type InvariantViolation,
} from './modules/reservations/index.js';
import { PgListener } from './platform/database/pg-listener.js';
import { JobLoop, type JobStatus } from './platform/jobs/job-loop.js';
import { LeaderElection } from './platform/jobs/leader-election.js';
import { purgePublishedOutbox, relayOutbox } from './platform/outbox/outbox-relay.js';

/** Advisory lock key held by the leading worker ("theatre1" in ASCII). */
export const WORKER_LEADER_LOCK_KEY = 0x7468656174726531n;

export interface WorkerIntervals {
  /** Leader election retry / session check. */
  leaderMs: number;
  /** Outbox poll safety net; LISTEN 'outbox' wakes the relay immediately. */
  relayPollMs: number;
  sweepMs: number;
  invariantMs: number;
  purgeMs: number;
  /** Webhook inbox poll safety net; LISTEN 'payment_webhooks' wakes it immediately. */
  webhookPollMs: number;
  /** Booking expiry with provider reconciliation first (docs/07 §8.2). */
  bookingExpiryMs: number;
  /** Reconciliation of open payments and unsettled refunds. */
  reconcileMs: number;
  refundsMs: number;
  /** Confirmation email queue poll; outbox notifications also wake it. */
  emailPollMs: number;
  /** Phase 8B: mass refunds of cancelled shows, in batches. */
  showCancellationMs: number;
}

export const DEFAULT_INTERVALS: WorkerIntervals = {
  leaderMs: 5_000,
  relayPollMs: 1_000,
  sweepMs: 15_000,
  invariantMs: 5 * 60_000,
  purgeMs: 60 * 60_000,
  webhookPollMs: 1_000,
  bookingExpiryMs: 30_000,
  reconcileMs: 5 * 60_000,
  refundsMs: 60_000,
  emailPollMs: 5_000,
  showCancellationMs: 2_000,
};

/** Checkout jobs (Phase 7b). Optional so the worker can run without payments configured. */
export interface CheckoutJobs {
  payments: PaymentDeps;
  email: EmailJobDeps;
}

export interface WorkerOptions {
  pool: pg.Pool;
  databaseUrl: string;
  logger: Logger;
  intervals?: Partial<WorkerIntervals>;
  /** Port for GET /health with leader and job status; 0 or undefined disables it. */
  statusPort?: number;
  lockKey?: bigint;
  /** Instance label for logs and the status endpoint. */
  instanceId?: string;
  checkout?: CheckoutJobs;
}

export interface WorkerStatus {
  instanceId: string;
  leader: boolean;
  jobs: JobStatus[];
  invariantViolations: InvariantViolation[];
}

/**
 * The background worker (docs/02 §9, ADR-014): one process type, any number of instances.
 * Only the instance holding the advisory lock runs jobs:
 *   - outbox relay: LISTEN 'outbox' + 1 s poll → pg_notify('live_events'),
 *   - hold sweeper: every 15 s,
 *   - invariant checker: every 5 min (violations are logged at error level and exposed),
 *   - outbox retention: hourly,
 *   - with `checkout` (Phase 7b): webhook inbox (LISTEN 'payment_webhooks' + 1 s poll), booking
 *     expiry with reconciliation (30 s), payment reconciliation (5 min), refund retries (1 min)
 *     and confirmation emails (woken by outbox notifications, 5 s poll).
 */
export class WorkerRuntime {
  readonly instanceId: string;
  private readonly logger: Logger;
  private readonly leader: LeaderElection;
  private readonly jobs: JobLoop[];
  private readonly relay: JobLoop;
  private readonly outboxListener: PgListener;
  private readonly webhookListener: PgListener | undefined;
  private readonly email: JobLoop | undefined;
  private violations: InvariantViolation[] = [];
  private transition: Promise<void> = Promise.resolve();
  private server: Server | undefined;

  constructor(private readonly options: WorkerOptions) {
    const intervals = { ...DEFAULT_INTERVALS, ...options.intervals };
    this.instanceId = options.instanceId ?? `worker-${process.pid}`;
    this.logger = options.logger.child({ worker: this.instanceId });
    const onError = (job: string) => (error: unknown) =>
      this.logger.error({ err: error, job }, `Job ${job} failed`);

    this.relay = new JobLoop(
      'outbox-relay',
      intervals.relayPollMs,
      () => relayOutbox(options.pool, LIVE_EVENTS_CHANNEL),
      onError('outbox-relay'),
    );
    const sweeper = new JobLoop(
      'hold-sweeper',
      intervals.sweepMs,
      async () => {
        const result = await sweepExpiredHolds(options.pool);
        if (result.releasedSeats || result.expiredHolds) {
          this.logger.info(result, 'Released expired holds');
          this.relay.trigger();
        }
        return result;
      },
      onError('hold-sweeper'),
    );
    const invariants = new JobLoop(
      'invariant-checker',
      intervals.invariantMs,
      async () => {
        this.violations = await findInvariantViolations(options.pool);
        if (this.violations.length > 0) {
          this.logger.error(
            { violations: this.violations },
            `Reservation invariants violated (${this.violations.length})`,
          );
        }
        return { violations: this.violations.length };
      },
      onError('invariant-checker'),
    );
    const purge = new JobLoop(
      'outbox-retention',
      intervals.purgeMs,
      async () => ({ deleted: await purgePublishedOutbox(options.pool) }),
      onError('outbox-retention'),
    );
    this.jobs = [this.relay, sweeper, invariants, purge];

    const checkout = options.checkout;
    if (checkout) {
      // Webhook inbox (docs/07 §7.3), booking expiry (§8.2), reconciliation, refunds, emails.
      const inbox = new JobLoop(
        'webhook-inbox',
        intervals.webhookPollMs,
        () => drainWebhookInbox(checkout.payments),
        onError('webhook-inbox'),
      );
      const email = new JobLoop(
        'confirmation-email',
        intervals.emailPollMs,
        () => sendQueuedConfirmationEmails(checkout.email),
        onError('confirmation-email'),
      );
      this.email = email;
      this.jobs.push(
        inbox,
        new JobLoop(
          'booking-expiry',
          intervals.bookingExpiryMs,
          async () => {
            const result = await expireOverdueBookings(checkout.payments);
            if (result.expired + result.confirmed > 0) this.relay.trigger();
            return result;
          },
          onError('booking-expiry'),
        ),
        new JobLoop(
          'payment-reconciliation',
          intervals.reconcileMs,
          () => reconcileOpenPayments(checkout.payments),
          onError('payment-reconciliation'),
        ),
        new JobLoop(
          'refunds',
          intervals.refundsMs,
          async () => ({ submitted: await submitDueRefunds(checkout.payments) }),
          onError('refunds'),
        ),
        email,
        // Phase 8B: cancelled shows are drained in batches (holds released, bookings refunded).
        new JobLoop(
          'show-cancellations',
          intervals.showCancellationMs,
          async () => {
            const result = await processShowCancellations(checkout.payments);
            if (result.holdsReleased + result.bookingsRefunded > 0) {
              this.logger.info(result, 'Show cancellations progressed');
              this.relay.trigger();
              email.trigger();
            }
            return result;
          },
          onError('show-cancellations'),
        ),
      );
      this.webhookListener = new PgListener({
        url: options.databaseUrl,
        channel: PAYMENT_WEBHOOKS_CHANNEL,
        applicationName: 'theatre-buddy-worker-webhooks',
        onNotification: () => inbox.trigger(),
        onReconnect: () => inbox.trigger(),
        onError: (error) => this.logger.warn({ err: error }, 'Webhook LISTEN connection error'),
      });
    }

    this.outboxListener = new PgListener({
      url: options.databaseUrl,
      channel: 'outbox',
      applicationName: 'theatre-buddy-worker-outbox',
      onNotification: () => {
        this.relay.trigger();
        // booking.confirmed queues an email in the same transaction as its outbox event.
        this.email?.trigger();
      },
      onReconnect: () => this.relay.trigger(),
      onError: (error) => this.logger.warn({ err: error }, 'Outbox LISTEN connection error'),
    });

    this.leader = new LeaderElection({
      url: options.databaseUrl,
      lockKey: options.lockKey ?? WORKER_LEADER_LOCK_KEY,
      applicationName: 'theatre-buddy-worker-leader',
      intervalMs: intervals.leaderMs,
      onChange: (isLeader) => {
        this.transition = this.transition.then(() =>
          isLeader ? this.becomeLeader() : this.stepDown(),
        );
      },
      onError: (error) => this.logger.warn({ err: error }, 'Leader election connection error'),
    });
  }

  get isLeader(): boolean {
    return this.leader.isLeader;
  }

  status(): WorkerStatus {
    return {
      instanceId: this.instanceId,
      leader: this.leader.isLeader,
      jobs: this.jobs.map((job) => job.status),
      invariantViolations: this.violations,
    };
  }

  async start(): Promise<void> {
    await this.leader.start();
    await this.transition;
    if (this.options.statusPort) await this.startStatusServer(this.options.statusPort);
    this.logger.info(`Worker started (${this.leader.isLeader ? 'leader' : 'follower'})`);
  }

  /** Graceful shutdown: finish in-flight jobs, then release leadership and connections. */
  async stop(): Promise<void> {
    await new Promise<void>((resolve) =>
      this.server ? this.server.close(() => resolve()) : resolve(),
    );
    await this.stepDown();
    await this.leader.stop();
    await this.transition;
    this.logger.info('Worker stopped');
  }

  /** Waits for pending leadership changes (tests). */
  settled(): Promise<void> {
    return this.transition;
  }

  private async becomeLeader(): Promise<void> {
    this.logger.info('Became leader: starting jobs');
    await this.outboxListener.start().catch((error: unknown) => {
      // The poll keeps the relay going; the listener reconnects on its own.
      this.logger.warn({ err: error }, 'Could not LISTEN on outbox; relying on polling');
    });
    await this.webhookListener?.start().catch((error: unknown) => {
      this.logger.warn({ err: error }, 'Could not LISTEN on payment_webhooks; relying on polling');
    });
    for (const job of this.jobs) job.start();
  }

  private async stepDown(): Promise<void> {
    await Promise.all(this.jobs.map((job) => job.stop()));
    await this.outboxListener.stop();
    await this.webhookListener?.stop();
  }

  private async startStatusServer(port: number): Promise<void> {
    this.server = createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/health') {
        const status = this.status();
        res.writeHead(status.invariantViolations.length ? 500 : 200, {
          'content-type': 'application/json',
        });
        res.end(JSON.stringify(status));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => this.server!.listen(port, resolve));
    this.logger.info(`Worker status on http://localhost:${port}/health`);
  }
}
