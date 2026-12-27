// Rate limiting behind an interface: in memory here, or shared through Upstash (upstash.ts).

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  /** Epoch milliseconds when the window resets. */
  reset: number;
}

export interface RateLimiter {
  limit(
    key: string,
    rule: { limit: number; windowMs: number },
  ): Promise<RateLimitResult>;
}

/** Fixed-window counter in process memory. Per instance, so only a stopgap on serverless. */
export class MemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<
    string,
    { count: number; reset: number }
  >();

  constructor(private readonly now: () => number = Date.now) {}

  async limit(
    key: string,
    rule: { limit: number; windowMs: number },
  ): Promise<RateLimitResult> {
    const now = this.now();
    let w = this.windows.get(key);
    if (!w || w.reset <= now) {
      w = { count: 0, reset: now + rule.windowMs };
      this.windows.set(key, w);
      if (this.windows.size > 10_000) this.sweep(now);
    }
    w.count++;
    return {
      success: w.count <= rule.limit,
      limit: rule.limit,
      remaining: Math.max(0, rule.limit - w.count),
      reset: w.reset,
    };
  }

  private sweep(now: number) {
    for (const [k, w] of this.windows)
      if (w.reset <= now) this.windows.delete(k);
  }
}

/** Lets everything through (tests). */
export const noRateLimit: RateLimiter = {
  async limit(_key, rule) {
    return {
      success: true,
      limit: rule.limit,
      remaining: rule.limit,
      reset: 0,
    };
  },
};

export const RULES = {
  search: { limit: 60, windowMs: 60_000 },
  signIn: { limit: 10, windowMs: 60_000 },
  write: { limit: 30, windowMs: 60_000 },
  mcp: { limit: 60, windowMs: 60_000 },
  ai: { limit: 10, windowMs: 60_000 },
  read: { limit: 300, windowMs: 60_000 },
  /** Messages one card may ask for: address confirmations and password links. */
  mail: { limit: 4, windowMs: 3_600_000 },
} as const;
