export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Seconds until the current window resets. */
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window counters held in process memory. Correct for a single API instance;
 * with several instances each enforces its own limit, so Phase 9 moves the counters
 * to a shared store (ADR-014). The clock is injectable for tests.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private operations = 0;

  constructor(private readonly now: () => number = Date.now) {}

  hit(key: string, limit: number, windowMs: number): RateLimitResult {
    const now = this.now();
    this.pruneOccasionally(now);

    let bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    return {
      allowed: bucket.count <= limit,
      remaining: Math.max(0, limit - bucket.count),
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  get size(): number {
    return this.buckets.size;
  }

  /** Drops expired buckets every 1,000 operations so memory stays bounded. */
  private pruneOccasionally(now: number): void {
    this.operations += 1;
    if (this.operations % 1000 !== 0) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}
