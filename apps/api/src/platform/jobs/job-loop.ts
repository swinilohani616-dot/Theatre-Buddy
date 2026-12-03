export interface JobStatus {
  name: string;
  running: boolean;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
  lastResult: unknown;
  runs: number;
  failures: number;
}

/**
 * A DB-driven job loop (ADR-014): runs `work` every `intervalMs`, never overlapping itself.
 * `trigger()` runs it as soon as the current run finishes (used by LISTEN wake-ups).
 * `stop()` waits for the in-flight run, so shutdown never cuts a transaction short.
 */
export class JobLoop<T = unknown> {
  private timer: NodeJS.Timeout | undefined;
  private current: Promise<void> | undefined;
  private rerun = false;
  private active = false;
  private readonly state: JobStatus;

  constructor(
    readonly name: string,
    private readonly intervalMs: number,
    private readonly work: () => Promise<T>,
    private readonly onError: (error: unknown) => void = () => undefined,
  ) {
    this.state = {
      name,
      running: false,
      lastStartedAt: null,
      lastFinishedAt: null,
      lastError: null,
      lastResult: null,
      runs: 0,
      failures: 0,
    };
  }

  get status(): JobStatus {
    return { ...this.state };
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.trigger();
  }

  /** Runs now, or right after the current run. */
  trigger(): void {
    if (!this.active) return;
    if (this.current) {
      this.rerun = true;
      return;
    }
    clearTimeout(this.timer);
    this.current = this.runOnce().finally(() => {
      this.current = undefined;
      if (!this.active) return;
      if (this.rerun) {
        this.rerun = false;
        this.trigger();
      } else {
        this.timer = setTimeout(() => this.trigger(), this.intervalMs);
      }
    });
  }

  async stop(): Promise<void> {
    this.active = false;
    this.rerun = false;
    clearTimeout(this.timer);
    await this.current;
  }

  private async runOnce(): Promise<void> {
    this.state.running = true;
    this.state.lastStartedAt = new Date().toISOString();
    try {
      this.state.lastResult = await this.work();
      this.state.lastError = null;
    } catch (error) {
      this.state.failures += 1;
      this.state.lastError = error instanceof Error ? error.message : String(error);
      this.onError(error);
    } finally {
      this.state.runs += 1;
      this.state.running = false;
      this.state.lastFinishedAt = new Date().toISOString();
    }
  }
}
