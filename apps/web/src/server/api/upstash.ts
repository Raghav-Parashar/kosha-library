// Rate limits shared by every server instance, through Upstash Redis' REST API (free tier).
import { createHash } from "node:crypto";
import {
  MemoryRateLimiter,
  type RateLimiter,
  type RateLimitResult,
} from "./rate-limit";

const TIMEOUT_MS = 800;

/**
 * A fixed window per key, counted with INCR. Keys are hashed: they hold IP addresses and user ids,
 * which have no business in another service. If Redis is slow or down, this instance's own memory
 * does the counting, so an outage neither blocks readers nor lifts the limits.
 */
export class UpstashRateLimiter implements RateLimiter {
  private readonly fallback: MemoryRateLimiter;

  constructor(
    private readonly config: { url: string; token: string },
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    this.fallback = new MemoryRateLimiter(now);
  }

  async limit(
    key: string,
    rule: { limit: number; windowMs: number },
  ): Promise<RateLimitResult> {
    const window = Math.floor(this.now() / rule.windowMs);
    const hashed = createHash("sha256").update(key).digest("hex").slice(0, 32);
    const name = `kosha:rl:${hashed}:${window}`;
    try {
      const res = await this.fetcher(
        `${this.config.url.replace(/\/$/, "")}/pipeline`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${this.config.token}` },
          body: JSON.stringify([
            ["INCR", name],
            ["PEXPIRE", name, rule.windowMs * 2],
          ]),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!res.ok) throw new Error(`status ${res.status}`);
      const [incr] = (await res.json()) as { result?: unknown }[];
      const count = incr?.result;
      if (typeof count !== "number") throw new Error("no count");
      return {
        success: count <= rule.limit,
        limit: rule.limit,
        remaining: Math.max(0, rule.limit - count),
        reset: (window + 1) * rule.windowMs,
      };
    } catch (err) {
      console.warn("[rate-limit] Redis unavailable, counting in memory", {
        name: (err as Error).name,
      });
      return this.fallback.limit(key, rule);
    }
  }
}
