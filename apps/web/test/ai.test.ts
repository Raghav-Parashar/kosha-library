import { CircuitBreaker } from "@kosha/ai";
import { rateLimited, scriptedModel } from "@kosha/ai/testing";
import { aiAction, auditLog, member, user } from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryRateLimiter } from "@/server/api/rate-limit";
import { readConfig } from "@/server/config";
import { apiHarness } from "./harness";
import { parseSse } from "./sse";

let h: Awaited<ReturnType<typeof apiHarness>>;
let aisha: string;
let ravi: string;
beforeAll(async () => {
  h = await apiHarness();
  aisha = (await h.signIn("aisha")).cookie;
  ravi = (await h.signIn("ravi")).cookie;
});
afterAll(async () => {
  await h.close();
});

async function ask(
  harness: typeof h,
  cookie: string | undefined,
  message: string,
  mode?: "template",
) {
  const r = await harness.call("POST", "/ai/chat", {
    cookie,
    body: { message, ...(mode ? { mode } : {}) },
  });
  return { ...r, events: r.status === 200 ? parseSse(r.json as string) : [] };
}

describe("POST /ai/chat", () => {
  it("needs a session", async () => {
    const r = await ask(h, undefined, "hello");
    expect(r.status).toBe(401);
  });

  it("streams a template turn in order", async () => {
    const r = await ask(h, aisha, "Can I reserve Klara and the Sun?");
    expect(r.res.headers.get("content-type")).toContain("text/event-stream");
    expect(r.events.map((e) => e.event)).toEqual([
      "intent",
      "cards",
      "text",
      "proposal",
      "done",
    ]);
    expect(r.events.at(-1)?.data).toEqual({ type: "done", source: "template" });
    expect(r.events[1]?.data.items[0]).toMatchObject({
      title: "Klara and the Sun",
      callNumber: expect.any(String),
    });
  });

  it("is in the OpenAPI document", async () => {
    const r = await h.call("GET", "/openapi.json");
    expect(Object.keys(r.json.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/ai/chat",
        "/api/v1/ai/actions/{id}/confirm",
        "/api/v1/ai/actions/{id}/cancel",
      ]),
    );
  });
});

describe("the audit log", () => {
  it("records which tools ran and the slip, never the question or the book", async () => {
    const r = await ask(h, aisha, "Can I reserve Atomic Habits?");
    const proposal = r.events.find((e) => e.event === "proposal")?.data
      .proposal;
    const rows = await h.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "ai.tools"));
    const row = rows.at(-1);
    expect(row?.actorMemberId).toBeTruthy();
    expect(row?.detail).toMatchObject({ source: "template" });
    const calls = (row?.detail as { calls?: unknown[] } | undefined)?.calls;
    expect(calls).toContainEqual({
      tool: "proposeHold",
      ok: true,
      actionId: proposal.actionId,
    });
    expect(JSON.stringify(rows)).not.toMatch(/atomic|reserve/i);
  });
});

describe("a book the member already has", () => {
  it("makes no slip for Godaan, which Aisha has on loan", async () => {
    const r = await ask(h, aisha, "Can you hold Godaan for me?", "template");
    expect(r.events.map((e) => e.event)).not.toContain("proposal");
    const said = r.events.find((e) => e.event === "text")?.data.delta;
    expect(said).toMatch(/^You already have \[\[work:[^\]]+\]\] on loan\.$/);
    expect(r.events.at(-1)?.data).toEqual({ type: "done", source: "template" });
  });

  it("makes no slip for The Wild Robot, which Aisha already holds", async () => {
    const r = await ask(h, aisha, "Place a hold on The Wild Robot", "template");
    expect(r.events.map((e) => e.event)).not.toContain("proposal");
    expect(r.events.find((e) => e.event === "text")?.data.delta).toMatch(
      /^You already have a hold on \[\[work:/,
    );
  });
});

describe("confirming a proposal", () => {
  it("places the hold only on the member's confirm, once", async () => {
    const r = await ask(h, aisha, "Can I reserve Klara and the Sun?");
    const actionId = r.events.find((e) => e.event === "proposal")?.data.proposal
      .actionId as string;

    const theirs = await h.call("POST", `/ai/actions/${actionId}/confirm`, {
      cookie: ravi,
    });
    expect(theirs.status).toBe(404);

    const ok = await h.call("POST", `/ai/actions/${actionId}/confirm`, {
      cookie: aisha,
    });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({
      kind: "hold",
      hold: { status: expect.any(String) },
    });

    const again = await h.call("POST", `/ai/actions/${actionId}/confirm`, {
      cookie: aisha,
    });
    expect(again.status).toBe(409);
    expect(again.json.code).toBe("action_not_pending");
  });

  it("cancels", async () => {
    const r = await ask(h, aisha, "Place a hold on The Psychology of Money");
    const actionId = r.events.find((e) => e.event === "proposal")?.data.proposal
      .actionId as string;
    const c = await h.call("POST", `/ai/actions/${actionId}/cancel`, {
      cookie: aisha,
    });
    expect(c.status).toBe(200);
    expect(c.json.status).toBe("cancelled");
    const [row] = await h.db
      .select()
      .from(aiAction)
      .where(eq(aiAction.id, actionId));
    expect(row?.status).toBe("cancelled");
  });
});

describe("with a model", () => {
  it("streams the model's answer and keeps every member detail out of the prompt", async () => {
    const { model, prompts } = scriptedModel([
      { tools: [{ name: "my_loans", input: {} }] },
      { text: "[[work:kosha:godaan]] is due soon." },
    ]);
    const m = await apiHarness({
      librarian: {
        providers: [{ name: "groq", model }],
        breaker: new CircuitBreaker(),
      },
    });
    try {
      const cookie = (await m.signIn("aisha")).cookie;
      const r = await ask(m, cookie, "What's due this week?");
      expect(r.events.at(-1)?.data).toEqual({ type: "done", source: "groq" });
      const [me] = await m.db
        .select()
        .from(member)
        .where(eq(member.userId, "demo-aisha"));
      const [u] = await m.db
        .select()
        .from(user)
        .where(eq(user.id, "demo-aisha"));
      const sent = JSON.stringify(prompts);
      for (const secret of [
        me?.displayName,
        me?.id,
        u?.email,
        u?.id,
        "Aisha",
      ]) {
        expect(secret).toBeTruthy();
        expect(sent).not.toContain(secret as string);
      }
    } finally {
      await m.close();
    }
  });

  it("answers from the template when Groq is rate limited", async () => {
    const { model } = scriptedModel([], { throwOnCall: rateLimited() });
    const m = await apiHarness({
      librarian: {
        providers: [{ name: "groq", model }],
        breaker: new CircuitBreaker(),
      },
    });
    try {
      const cookie = (await m.signIn("aisha")).cookie;
      const r = await ask(m, cookie, "Do you have Godaan?");
      expect(r.events.at(-1)?.data).toEqual({
        type: "done",
        source: "template",
      });
    } finally {
      await m.close();
    }
  });

  it("gives staff only their own loans, never the library's", async () => {
    const { model, prompts } = scriptedModel([
      { tools: [{ name: "my_loans", input: {} }] },
      { text: "Nothing due." },
    ]);
    const m = await apiHarness({
      librarian: {
        providers: [{ name: "groq", model }],
        breaker: new CircuitBreaker(),
      },
    });
    try {
      const cookie = (await m.signIn("ravi")).cookie;
      const a = await m.signIn("aisha");
      const theirs = await m.call("GET", "/loans?status=active", {
        cookie: a.cookie,
      });
      const titles = theirs.json.items.map(
        (l: { edition: { title: string } }) => l.edition.title,
      );
      expect(titles.length).toBeGreaterThan(0);
      await ask(m, cookie, "What's due this week?");
      const sent = JSON.stringify(prompts);
      expect(sent).toContain("my_loans");
      for (const t of titles) expect(sent).not.toContain(t);
    } finally {
      await m.close();
    }
  });

  it("template-mode asks cost no AI budget", async () => {
    const { model } = scriptedModel([{ text: "From the model." }]);
    const m = await apiHarness({
      aiTurnsPerDay: 1,
      librarian: {
        providers: [{ name: "groq", model }],
        breaker: new CircuitBreaker(),
      },
    });
    try {
      const cookie = (await m.signIn("aisha")).cookie;
      await ask(m, cookie, "hello", "template");
      expect((await ask(m, cookie, "hello")).events.at(-1)?.data.source).toBe(
        "groq",
      );
    } finally {
      await m.close();
    }
  });

  it("answers from the template once the daily AI budget is spent", async () => {
    const { model, prompts } = scriptedModel([{ text: "From the model." }]);
    const m = await apiHarness({
      aiTurnsPerDay: 1,
      librarian: {
        providers: [{ name: "groq", model }],
        breaker: new CircuitBreaker(),
      },
    });
    try {
      const cookie = (await m.signIn("aisha")).cookie;
      expect((await ask(m, cookie, "hello")).events.at(-1)?.data.source).toBe(
        "groq",
      );
      expect((await ask(m, cookie, "hello")).events.at(-1)?.data.source).toBe(
        "template",
      );
      expect(prompts).toHaveLength(1);
    } finally {
      await m.close();
    }
  });
});

describe("an AI budget of 0", () => {
  it("answers every live ask from the template", async () => {
    const { model, prompts } = scriptedModel([{ text: "From the model." }]);
    const m = await apiHarness({
      aiTurnsPerDay: 0,
      librarian: {
        providers: [{ name: "groq", model }],
        breaker: new CircuitBreaker(),
      },
    });
    try {
      for (const persona of ["aisha", "ravi"] as const) {
        const cookie = (await m.signIn(persona)).cookie;
        expect((await ask(m, cookie, "hello")).events.at(-1)?.data.source).toBe(
          "template",
        );
      }
      expect(prompts).toHaveLength(0);
    } finally {
      await m.close();
    }
  });

  it("is read from KOSHA_AI_TURNS_PER_DAY as 0; empty or invalid means 30", () => {
    const turns = (v: string | undefined) =>
      readConfig({ NODE_ENV: "test", KOSHA_AI_TURNS_PER_DAY: v }).aiTurnsPerDay;
    expect(turns("0")).toBe(0);
    expect(turns("12")).toBe(12);
    expect(turns("")).toBe(30);
    expect(turns(undefined)).toBe(30);
    expect(turns("lots")).toBe(30);
    expect(turns("-3")).toBe(30);
  });
});

describe("limits", () => {
  it("allows 10 asks a minute per user", async () => {
    const m = await apiHarness({ rateLimiter: new MemoryRateLimiter() });
    try {
      const cookie = (await m.signIn("aisha")).cookie;
      for (let i = 0; i < 10; i++)
        expect((await ask(m, cookie, "hello", "template")).status).toBe(200);
      expect((await ask(m, cookie, "hello", "template")).status).toBe(429);
    } finally {
      await m.close();
    }
  });
});
