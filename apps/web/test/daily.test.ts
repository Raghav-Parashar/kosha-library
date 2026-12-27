import { afterEach, describe, expect, it, vi } from "vitest";
import { UpstashRateLimiter } from "@/server/api/upstash";
import { resendSender } from "@/server/email";
import { apiHarness } from "./harness";

afterEach(() => vi.restoreAllMocks());

describe("GET /internal/daily", () => {
  it("doesn't exist without a secret, refuses a wrong one, and runs with the right one", async () => {
    const off = await apiHarness();
    try {
      expect((await off.call("GET", "/internal/daily")).status).toBe(404);
    } finally {
      await off.close();
    }
    const h = await apiHarness({
      cronSecret: "cron-test-secret",
      sendNotice: async () => {},
      demoMode: false,
    });
    try {
      const as = (v: string) =>
        h.call("GET", "/internal/daily", { headers: { authorization: v } });
      expect((await as("Bearer cron")).status).toBe(401);
      const ok = await as("Bearer cron-test-secret");
      expect(ok.status).toBe(200);
      expect(ok.json).toMatchObject({
        libraries: [
          {
            library: "central",
            overdueQueued: expect.any(Number),
            notices: { failed: 0 },
          },
        ],
      });
    } finally {
      await h.close();
    }
  });
});

describe("resendSender", () => {
  const m = { id: "n1", to: "a@example.test", subject: "S", text: "T" };
  it("sends once per notice id and throws when refused", async () => {
    const calls: RequestInit[] = [];
    const reply = (status: number) =>
      (async (_u: unknown, init: RequestInit) => {
        calls.push(init);
        return new Response("{}", { status });
      }) as unknown as typeof fetch;
    const conf = { apiKey: "k", from: "Kosha <l@example.test>" };
    await resendSender(conf, reply(200))(m);
    expect(calls[0]?.headers).toMatchObject({
      "idempotency-key": "kosha-notice/n1",
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(resendSender(conf, reply(422))(m)).rejects.toThrow(/422/);
  });
});

describe("UpstashRateLimiter", () => {
  const rule = { limit: 2, windowMs: 60_000 };
  const conf = { url: "https://redis.example.test/", token: "t" };

  it("counts in Redis without sending the key itself", async () => {
    let n = 0;
    const bodies: string[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      expect(url).toBe("https://redis.example.test/pipeline");
      bodies.push(String(init.body));
      return Response.json([{ result: ++n }, { result: 1 }]);
    }) as unknown as typeof fetch;
    const rl = new UpstashRateLimiter(conf, fake, () => 90_000);
    expect(await rl.limit("search:203.0.113.9", rule)).toMatchObject({
      success: true,
      remaining: 1,
      reset: 120_000,
    });
    await rl.limit("search:203.0.113.9", rule);
    expect((await rl.limit("search:203.0.113.9", rule)).success).toBe(false);
    expect(bodies.join()).not.toContain("203.0.113.9");
  });

  it("still limits, in memory, when Redis is down", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const down = (async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    const rl = new UpstashRateLimiter(conf, down);
    await rl.limit("a", rule);
    await rl.limit("a", rule);
    expect((await rl.limit("a", rule)).success).toBe(false);
  });
});
