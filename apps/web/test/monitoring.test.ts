import { CircuitBreaker, MemoryAnswerStore } from "@kosha/ai";
import { scriptedModel } from "@kosha/ai/testing";
import { auditLog } from "@kosha/db";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { type AiTurn, langfuseSink, type TraceSink } from "@/server/ai-traces";
import { UpstashAnswerStore } from "@/server/answer-store";
import { MemoryRateLimiter } from "@/server/api/rate-limit";
import {
  errorEvent,
  parseDsn,
  safePath,
  sentryReporter,
} from "@/server/error-reports";
import { apiHarness } from "./harness";
import { parseSse } from "./sse";

const meta = { id: "a".repeat(32), now: new Date(0), environment: "test" };

describe("error reports", () => {
  it("reads a DSN, and refuses what isn't one", () => {
    expect(parseDsn("https://abc@o1.ingest.sentry.io/42")).toEqual({
      url: "https://o1.ingest.sentry.io/api/42/envelope/",
      key: "abc",
    });
    expect(parseDsn("https://o1.ingest.sentry.io/42")).toBeNull();
    expect(parseDsn("nope")).toBeNull();
  });

  it("never carries the message, the query's values or an id", () => {
    const pg = Object.assign(new Error("Key (email)=(aisha@x.org) exists"), {
      code: "23505",
    });
    const err = new Error("Failed query: insert…\nparams: aisha@x.org", {
      cause: pg,
    });
    const event = errorEvent(
      err,
      {
        kind: "api",
        method: "POST",
        path: "/api/v1/desk/members/5f0c1d2e-0000-4000-8000-000000000001/age-band?q=aisha",
      },
      meta,
    );
    expect(JSON.stringify(event)).not.toMatch(/aisha|params|5f0c1d2e/);
    expect(event.transaction).toBe("/api/v1/desk/members/:id/age-band");
    expect(event.tags).toMatchObject({ code: "23505", method: "POST" });
    const frames = event.exception.values[1]?.stacktrace?.frames;
    // Oldest first: the last frame is where it was thrown.
    expect(frames?.at(-1)?.filename).toContain("monitoring.test.ts");
  });

  it("takes book ids out of paths", () => {
    expect(safePath("/api/v1/works/godaan")).toBe("/api/v1/works/:id");
    expect(safePath("/api/v1/works/kosha%3Agodaan/similar")).toBe(
      "/api/v1/works/:id/similar",
    );
  });

  it("sends an envelope, goes quiet after a 429, and never throws", async () => {
    let at = 0;
    const fetcher = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response("", { status: 429, headers: { "retry-after": "30" } }),
    );
    const report = sentryReporter(
      { dsn: "https://abc@o1.ingest.sentry.io/42", environment: "test" },
      fetcher,
      () => new Date(at),
    );
    await report?.(new TypeError("x"), { kind: "api" });
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe("https://o1.ingest.sentry.io/api/42/envelope/");
    const lines = String(init?.body).trimEnd().split("\n");
    const [head, item, event] = lines.map((l) => JSON.parse(l));
    expect(lines).toHaveLength(3);
    expect(event.event_id).toBe(head.event_id);
    expect(item).toEqual({
      type: "event",
      length: Buffer.byteLength(lines[2] as string),
    });
    at = 29_000;
    await report?.(new Error("y"), { kind: "api" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    at = 31_000;
    fetcher.mockRejectedValueOnce(new Error("offline"));
    await report?.(new Error("z"), { kind: "api" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("reports an unexpected API error, not a refusal", async () => {
    const reportError = vi.fn(async () => {});
    const h = await apiHarness({
      reportError,
      rateLimiter: {
        limit: async (key, rule) => {
          if (key.startsWith("search")) throw new Error("boom");
          return new MemoryRateLimiter().limit(key, rule);
        },
      },
    });
    expect((await h.call("GET", "/search?q=godaan")).status).toBe(500);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect((await h.call("GET", "/loans")).status).toBe(401);
    expect(reportError).toHaveBeenCalledTimes(1);
    await h.close();
  });
});

describe("librarian traces and kept answers", () => {
  it("traces a turn without its words, and answers a repeat for free", async () => {
    const turns: AiTurn[] = [];
    const trace: TraceSink = async (t) => {
      turns.push(t);
    };
    const { model, calls } = scriptedModel([
      { tools: [{ name: "search_catalog", input: { query: "wild robot" } }] },
      { text: "Try [[work:kosha:wild-robot-escapes]]." },
    ]);
    const h = await apiHarness({
      trace,
      answers: new MemoryAnswerStore(),
      aiTurnsPerDay: 1,
      librarian: {
        providers: [{ name: "groq", model }],
        breaker: new CircuitBreaker(),
      },
    });
    const { cookie } = await h.signIn("aisha");
    const ask = async (message: string) =>
      parseSse(
        (await h.call("POST", "/ai/chat", { cookie, body: { message } }))
          .json as string,
      ).at(-1)?.data;
    const q = "Do you have The Wild Robot Escapes?";
    expect(await ask(q)).toEqual({ type: "done", source: "groq" });
    const spent = calls.length;
    // The day's one turn is gone, but this answer costs nothing.
    expect(await ask(q)).toEqual({
      type: "done",
      source: "groq",
      cached: true,
    });
    expect(calls).toHaveLength(spent);
    expect(await ask("Do you have Godaan?")).toMatchObject({
      source: "template",
    });
    expect(turns.map((t) => [t.source, t.cached, t.attempts.length])).toEqual([
      ["groq", false, 1],
      ["groq", true, 0],
      ["template", false, 0],
    ]);
    const rows = await h.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "ai.tools"));
    expect(rows.some((r) => (r.detail as { cached?: true }).cached)).toBe(true);

    const fetcher = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response("{}"),
    );
    await langfuseSink(
      {
        url: "https://cloud.langfuse.com/",
        secretKey: "s",
        projectId: "p",
        environment: "test",
      },
      fetcher,
    )(turns[0] as AiTurn);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe("https://cloud.langfuse.com/api/public/otel/v1/traces");
    const body = String(init?.body);
    expect(body).not.toMatch(/robot|aisha/i);
    const spans = JSON.parse(body).resourceSpans[0].scopeSpans[0].spans;
    expect(spans).toHaveLength(2);
    expect(spans[1].parentSpanId).toBe(spans[0].spanId);
    await h.close();
  });
});

describe("UpstashAnswerStore", () => {
  it("keeps JSON with an expiry, and finds nothing when Redis is down", async () => {
    const kept = new Map<string, string>();
    const fetcher = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        const [cmd, key, value] = JSON.parse(String(init?.body));
        if (cmd === "SET") kept.set(key, value);
        return Response.json({ result: kept.get(key) ?? null });
      },
    );
    const store = new UpstashAnswerStore(
      { url: "https://r", token: "t" },
      fetcher,
    );
    await store.set("k", { a: 1 }, 5000);
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual([
      "SET",
      "kosha:answer:k",
      '{"a":1}',
      "PX",
      5000,
    ]);
    expect(await store.get("k")).toEqual({ a: 1 });
    expect(await store.get("other")).toBeNull();
    fetcher.mockRejectedValue(new Error("down"));
    expect(await store.get("k")).toBeNull();
    await store.set("k", 1, 1);
  });
});
