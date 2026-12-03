import { createServer, type Server } from 'node:http';
import type pg from 'pg';
import type { Logger } from 'pino';
import { LIVE_EVENTS_CHANNEL } from './modules/realtime/live-message.js';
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
}

export const DEFAULT_INTERVALS: WorkerIntervals = {
  leaderMs: 5_000,
  relayPollMs: 1_000,
  sweepMs: 15_000,
  invariantMs: 5 * 60_000,
  purgeMs: 60 * 60_000,
};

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
 *   - outbox retention: hourly.
 */
export class WorkerRuntime {
  readonly instanceId: string;
  private readonly logger: Logger;
  private readonly leader: LeaderElection;
  private readonly jobs: JobLoop[];
  private readonly relay: JobLoop;
  private readonly outboxListener: PgListener;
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

    this.outboxListener = new PgListener({
      url: options.databaseUrl,
      channel: 'outbox',
      applicationName: 'theatre-buddy-worker-outbox',
      onNotification: () => this.relay.trigger(),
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
    for (const job of this.jobs) job.start();
  }

  private async stepDown(): Promise<void> {
    await Promise.all(this.jobs.map((job) => job.stop()));
    await this.outboxListener.stop();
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
