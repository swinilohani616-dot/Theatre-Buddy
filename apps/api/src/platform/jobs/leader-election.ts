import pg from 'pg';

export interface LeaderElectionOptions {
  url: string;
  /** 64-bit advisory lock key shared by every worker instance. */
  lockKey: bigint;
  applicationName: string;
  /** How often a follower retries, and how often the leader checks its session. */
  intervalMs?: number;
  onChange: (isLeader: boolean) => void;
  onError?: (error: unknown) => void;
}

/**
 * Leader election with a PostgreSQL session-level advisory lock (ADR-014): exactly one
 * worker instance runs the job loops. The lock lives as long as the session, so if the
 * leader crashes or loses its connection PostgreSQL releases it and a follower takes over
 * within one interval. The leader pings its session each interval and steps down at once
 * if the connection is gone.
 */
export class LeaderElection {
  private client: pg.Client | undefined;
  private timer: NodeJS.Timeout | undefined;
  private leader = false;
  private stopped = true;
  private ticking: Promise<void> = Promise.resolve();

  constructor(private readonly options: LeaderElectionOptions) {}

  get isLeader(): boolean {
    return this.leader;
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.tick();
    this.schedule();
  }

  /** Steps down (releasing the lock with the session) and stops campaigning. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.ticking;
    await this.dropSession();
  }

  private schedule(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.ticking = this.tick().finally(() => this.schedule());
    }, this.options.intervalMs ?? 5_000);
  }

  private async tick(): Promise<void> {
    try {
      if (this.leader) {
        await this.client!.query('SELECT 1'); // still connected, so still holding the lock
        return;
      }
      if (!this.client) await this.openSession();
      const { rows } = await this.client!.query<{ acquired: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS acquired',
        [this.options.lockKey.toString()],
      );
      if (rows[0]?.acquired && !this.stopped) this.setLeader(true);
    } catch (error) {
      this.options.onError?.(error);
      await this.dropSession();
    }
  }

  private async openSession(): Promise<void> {
    const client = new pg.Client({
      connectionString: this.options.url,
      application_name: this.options.applicationName,
    });
    client.on('error', (error) => {
      this.options.onError?.(error);
      void this.dropSession();
    });
    await client.connect();
    this.client = client;
  }

  private async dropSession(): Promise<void> {
    const client = this.client;
    this.client = undefined;
    if (this.leader) this.setLeader(false);
    await client?.end().catch(() => undefined);
  }

  private setLeader(value: boolean): void {
    if (this.leader === value) return;
    this.leader = value;
    this.options.onChange(value);
  }
}
