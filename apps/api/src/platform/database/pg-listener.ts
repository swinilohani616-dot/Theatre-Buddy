import pg from 'pg';

export interface PgListenerOptions {
  url: string;
  channel: string;
  applicationName: string;
  onNotification: (payload: string | undefined) => void;
  /** Called after a lost connection is re-established (notifications may have been missed). */
  onReconnect?: () => void;
  onError?: (error: unknown) => void;
  /** Delay before reconnecting; doubles up to 10 s. */
  initialRetryMs?: number;
}

/**
 * A dedicated PostgreSQL connection that LISTENs on one channel and reconnects with backoff
 * when the connection drops. LISTEN needs a session of its own: pooled connections are
 * shared and would miss notifications between checkouts.
 */
export class PgListener {
  private client: pg.Client | undefined;
  private stopped = false;
  private retryMs: number;
  private retryTimer: NodeJS.Timeout | undefined;
  private connectedOnce = false;

  constructor(private readonly options: PgListenerOptions) {
    this.retryMs = options.initialRetryMs ?? 250;
  }

  get connected(): boolean {
    return this.client !== undefined;
  }

  /**
   * Resolves once listening. If the database is unreachable it resolves anyway and keeps
   * retrying in the background, so a process can start before its database is ready.
   */
  async start(): Promise<void> {
    this.stopped = false;
    try {
      await this.connect();
    } catch (error) {
      this.options.onError?.(error);
      this.scheduleReconnect();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    const client = this.client;
    this.client = undefined;
    await client?.end().catch(() => undefined);
  }

  private async connect(): Promise<void> {
    const client = new pg.Client({
      connectionString: this.options.url,
      application_name: this.options.applicationName,
    });
    client.on('notification', (message) => {
      if (message.channel === this.options.channel) this.options.onNotification(message.payload);
    });
    client.on('error', (error) => {
      this.options.onError?.(error);
      this.handleLoss(client);
    });
    client.on('end', () => this.handleLoss(client));
    try {
      await client.connect();
      await client.query(`LISTEN ${pg.escapeIdentifier(this.options.channel)}`);
    } catch (error) {
      await client.end().catch(() => undefined);
      throw error;
    }
    if (this.stopped) {
      await client.end().catch(() => undefined);
      return;
    }
    this.client = client;
    this.retryMs = this.options.initialRetryMs ?? 250;
    if (this.connectedOnce) this.options.onReconnect?.();
    this.connectedOnce = true;
  }

  private handleLoss(client: pg.Client): void {
    if (this.client !== client) return;
    this.client = undefined;
    client.end().catch(() => undefined);
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.connect().catch((error: unknown) => {
        this.options.onError?.(error);
        this.retryMs = Math.min(this.retryMs * 2, 10_000);
        this.scheduleReconnect();
      });
    }, this.retryMs);
  }
}
