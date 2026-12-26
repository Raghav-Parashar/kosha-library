// Recent librarian answers shared by every server instance, through Upstash Redis' REST API (free
// tier). Keys arrive hashed. When Redis is slow or down a lookup finds nothing. Server-only.
import type { AnswerStore } from "@kosha/ai";

const TIMEOUT_MS = 600;

export class UpstashAnswerStore implements AnswerStore {
  constructor(
    private readonly config: { url: string; token: string },
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async run(command: (string | number)[]): Promise<unknown> {
    const res = await this.fetcher(this.config.url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.config.token}` },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return ((await res.json()) as { result?: unknown }).result;
  }

  async get(key: string): Promise<unknown> {
    try {
      const kept = await this.run(["GET", `kosha:answer:${key}`]);
      return typeof kept === "string" ? JSON.parse(kept) : null;
    } catch (err) {
      console.warn("[answers] lookup failed", { name: (err as Error).name });
      return null;
    }
  }

  async set(key: string, value: unknown, ttlMs: number): Promise<void> {
    try {
      const name = `kosha:answer:${key}`;
      await this.run(["SET", name, JSON.stringify(value), "PX", ttlMs]);
    } catch (err) {
      console.warn("[answers] not kept", { name: (err as Error).name });
    }
  }
}
