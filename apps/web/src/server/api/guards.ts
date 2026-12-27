// Per-request guards: who is acting, rate limits, the demo write cap and idempotent replays.
import { createHash } from "node:crypto";
import type { Actor } from "@kosha/core";
import { demoQuota, idempotencyRecord } from "@kosha/db";
import { and, eq, sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { clearLibraryCache, libraryIdFor, sessionMember } from "../actor";
import { slugForHost } from "../library-hosts";
import type { AppEnv } from "./context";
import { type Problem, ProblemError, problemFrom } from "./problem";
import { RULES } from "./rate-limit";

type C = Context<AppEnv>;

/** Resolves the library and, if there is a session cookie, the acting member. */
export const resolveActor: MiddlewareHandler<AppEnv> = async (c, next) => {
  const deps = c.get("deps");
  // The address picks the library and nothing else: the session below must belong to a member of it.
  const host = c.req.header("host") ?? new URL(c.req.url).host;
  const libraryId = await libraryIdFor(
    deps.db,
    slugForHost(deps.libraryHosts ?? {}, host) ?? deps.librarySlug,
  );
  if (!libraryId) {
    throw new ProblemError(
      503,
      "library_not_seeded",
      "The library has not been set up",
      "Run pnpm db:seed.",
    );
  }
  c.set("libraryId", libraryId);
  const s = await sessionMember(
    deps.db,
    deps.auth,
    c.req.raw.headers,
    libraryId,
  );
  c.set("actor", s?.actor ?? null);
  c.set("sessionId", s?.sessionId ?? null);
  await next();
};

export { clearLibraryCache };

export function requireActor(c: C): Actor {
  const actor = c.get("actor");
  if (!actor) throw new ProblemError(401, "unauthenticated", "Sign in first");
  return actor;
}

/**
 * The first x-forwarded-for entry. Only trustworthy behind a proxy that sets the header itself
 * (Vercel does); elsewhere clients can spoof it, so IP-keyed limits are advisory there.
 */
export function clientIp(c: C): string {
  return (
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    c.req.header("x-real-ip") ||
    "local"
  );
}

export async function rateLimit(c: C, bucket: keyof typeof RULES, who: string) {
  const rule = RULES[bucket];
  const r = await c.get("deps").rateLimiter.limit(`${bucket}:${who}`, rule);
  if (!r.success) {
    throw new ProblemError(
      429,
      "rate_limited",
      "Too many requests",
      "Slow down and try again shortly.",
      {
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((r.reset - Date.now()) / 1000),
        ),
      },
    );
  }
}

/** Browsers send Origin on cross-site writes; refuse ones we don't trust (cookies are also SameSite=Lax). */
export const originCheck: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (
    c.req.method !== "GET" &&
    c.req.method !== "HEAD" &&
    c.req.method !== "OPTIONS"
  ) {
    const origin = c.req.header("origin");
    if (origin && !c.get("deps").trustedOrigins.includes(origin)) {
      throw new ProblemError(
        403,
        "untrusted_origin",
        "Request origin not allowed",
      );
    }
  }
  await next();
};

/**
 * Counts one librarian answer against the persona session's daily budget (spec §4).
 * Returns true when the budget is spent; the template then answers instead.
 */
export async function spendAiTurn(c: C, actor: Actor): Promise<boolean> {
  const deps = c.get("deps");
  // A budget of 0 turns live AI off for everyone, persona or not.
  if (deps.aiTurnsPerDay <= 0) return true;
  const sessionId = c.get("sessionId");
  if (!actor.persona || !sessionId) return false;
  const day = deps.now().toISOString().slice(0, 10);
  const [row] = await deps.db
    .insert(demoQuota)
    .values({
      libraryId: actor.libraryId,
      sessionId,
      day,
      writes: 0,
      aiTurns: 1,
    })
    .onConflictDoUpdate({
      target: [demoQuota.libraryId, demoQuota.sessionId, demoQuota.day],
      set: { aiTurns: sql`${demoQuota.aiTurns} + 1` },
    })
    .returning({ aiTurns: demoQuota.aiTurns });
  return (row?.aiTurns ?? 0) > deps.aiTurnsPerDay;
}

/** Rate limit and, for demo personas, cap writes per session per day (spec §9). */
export async function guardWrite(c: C, actor: Actor) {
  await rateLimit(c, "write", actor.userId);
  const deps = c.get("deps");
  const sessionId = c.get("sessionId");
  if (!actor.persona || !sessionId) return;
  const day = deps.now().toISOString().slice(0, 10);
  const [row] = await deps.db
    .insert(demoQuota)
    .values({ libraryId: actor.libraryId, sessionId, day, writes: 1 })
    .onConflictDoUpdate({
      target: [demoQuota.libraryId, demoQuota.sessionId, demoQuota.day],
      set: { writes: sql`${demoQuota.writes} + 1` },
    })
    .returning({ writes: demoQuota.writes });
  if ((row?.writes ?? 0) > deps.demoWritesPerDay) {
    throw new ProblemError(
      429,
      "demo_write_limit",
      "Demo limit reached",
      `Demo sessions can make ${deps.demoWritesPerDay} changes a day. Sign in again tomorrow, or reset the demo.`,
    );
  }
}

export interface Outcome {
  status: number;
  body: unknown;
}

const KEY = /^[\x21-\x7e]{1,200}$/;

/**
 * Runs a mutation at most once per Idempotency-Key (per member). A retry with the same key and body
 * replays the stored response; the same key with a different body is refused.
 */
export async function idempotent(
  c: C,
  actor: Actor,
  opts: { required: boolean; body: unknown },
  run: (key: string | undefined) => Promise<Outcome>,
): Promise<never> {
  // Typed as `never` so route handlers accept it; it always resolves to a Response.
  return (await idempotentResponse(c, actor, opts, run)) as never;
}

async function idempotentResponse(
  c: C,
  actor: Actor,
  opts: { required: boolean; body: unknown },
  run: (key: string | undefined) => Promise<Outcome>,
): Promise<Response> {
  const key = c.req.header("idempotency-key");
  if (key === undefined) {
    if (opts.required) {
      throw new ProblemError(
        400,
        "idempotency_key_required",
        "Idempotency-Key header required",
        "Send a unique key (for example a UUID) with this request; retries reuse it.",
      );
    }
    const out = await run(undefined);
    return c.json(out.body as never, out.status as never);
  }
  if (!KEY.test(key))
    throw new ProblemError(
      400,
      "invalid_idempotency_key",
      "Invalid Idempotency-Key",
    );

  const db = c.get("deps").db;
  const path = new URL(c.req.url).pathname;
  const requestHash = createHash("sha256")
    .update(`${c.req.method} ${path}\n${JSON.stringify(opts.body ?? null)}`)
    .digest("hex");
  const where = and(
    eq(idempotencyRecord.libraryId, actor.libraryId),
    eq(idempotencyRecord.memberId, actor.memberId),
    eq(idempotencyRecord.key, key),
  );
  const [claimed] = await db
    .insert(idempotencyRecord)
    .values({
      libraryId: actor.libraryId,
      memberId: actor.memberId,
      key,
      method: c.req.method,
      path,
      requestHash,
    })
    .onConflictDoNothing()
    .returning({ key: idempotencyRecord.key });

  if (!claimed) {
    const [prior] = await db.select().from(idempotencyRecord).where(where);
    if (!prior || prior.requestHash !== requestHash) {
      throw new ProblemError(
        422,
        "idempotency_key_reused",
        "Idempotency key already used for a different request",
      );
    }
    if (prior.statusCode === null) {
      throw new ProblemError(
        409,
        "request_in_progress",
        "The first request with this key is still running",
      );
    }
    const replay = prior.responseBody;
    c.header("Idempotent-Replayed", "true");
    if (prior.statusCode >= 400) {
      return new Response(JSON.stringify(replay), {
        status: prior.statusCode,
        headers: {
          "content-type": "application/problem+json",
          "idempotent-replayed": "true",
        },
      });
    }
    return c.json(replay as never, prior.statusCode as never);
  }

  try {
    const out = await run(key);
    await db
      .update(idempotencyRecord)
      .set({ statusCode: out.status, responseBody: out.body })
      .where(where);
    return c.json(out.body as never, out.status as never);
  } catch (err) {
    const p: Problem = problemFrom(err, path);
    if (p.status >= 400 && p.status < 500 && p.status !== 429) {
      // A refusal is the answer to this request: replay it on retry.
      await db
        .update(idempotencyRecord)
        .set({ statusCode: p.status, responseBody: p })
        .where(where);
    } else {
      // Server errors and limits may succeed on retry.
      await db.delete(idempotencyRecord).where(where);
    }
    throw err;
  }
}

/** Dates and other values as JSON would carry them. */
export function toJson<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value));
}
