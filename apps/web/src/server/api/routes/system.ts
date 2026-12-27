// Health, session and demo persona sign-in, and the daily demo reset hook.
import { timingSafeEqual } from "node:crypto";
import { createRoute, z } from "@hono/zod-openapi";
import {
  borrowedTogether,
  deliverNotifications,
  listLibraries,
  localDate,
  runDaily,
  saveBorrowedTogether,
} from "@kosha/core";
import {
  DEMO_ANCHOR,
  DEMO_TIMEZONE,
  PERSONAS,
  resetDemo,
} from "@kosha/core/demo";
import { member } from "@kosha/db";
import { and, eq, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { ApiDeps, App, AppEnv } from "../context";
import { clearLibraryCache, clientIp, rateLimit } from "../guards";
import { ProblemError } from "../problem";
import { problemResponses, SessionInfo } from "../schemas";

export async function sessionInfo(c: Context<AppEnv>) {
  const actor = c.get("actor");
  if (!actor) return { signedIn: false, member: null };
  const [m] = await c
    .get("deps")
    .db.select()
    .from(member)
    .where(eq(member.id, actor.memberId));
  if (!m) return { signedIn: false, member: null };
  return {
    signedIn: true,
    member: {
      id: m.id,
      displayName: m.displayName,
      cardNumber: m.cardNumber,
      role: m.role,
      memberType: m.memberType,
      historyOptIn: m.historyOptIn,
      endpaperSeed: m.endpaperSeed,
      persona: m.demoPersona,
    },
  };
}

/** Constant-time comparison; different lengths are refused without comparing bytes. */
export function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Without a configured secret the internal routes don't exist. */
function requireCron(c: Context<AppEnv>) {
  const { cronSecret } = c.get("deps");
  if (!cronSecret) throw new ProblemError(404, "not_found", "Not found");
  if (!sameSecret(c.req.header("authorization") ?? "", `Bearer ${cronSecret}`))
    throw new ProblemError(401, "unauthenticated", "Bad cron secret");
}

/**
 * After the loans to unlink are unlinked, so a pair never outlives the loans behind it by more than a
 * day. The discovery database is optional: when it fails, the rest of the daily job still counts.
 */
async function refreshTogether(deps: ApiDeps, libraryId: string) {
  if (!deps.discovery) return null;
  try {
    return await saveBorrowedTogether(
      deps.discovery,
      libraryId,
      await borrowedTogether(deps.db, libraryId),
    );
  } catch (err) {
    console.warn("[daily] borrowed together failed", {
      name: (err as Error)?.name,
    });
    return null;
  }
}

/** Copies Set-Cookie headers from a Better Auth response onto ours. */
export function forwardCookies(c: Context<AppEnv>, res: Response) {
  for (const cookie of res.headers.getSetCookie())
    c.header("set-cookie", cookie, { append: true });
}

export function registerSystem(app: App) {
  app.openapi(
    createRoute({
      method: "get",
      path: "/health",
      tags: ["System"],
      summary: "Liveness and database check",
      responses: {
        200: {
          description: "Up",
          content: {
            "application/json": {
              schema: z.object({
                status: z.literal("ok"),
                database: z.enum(["ok", "unavailable"]),
                time: z.string(),
              }),
            },
          },
        },
      },
    }),
    async (c) => {
      let database: "ok" | "unavailable" = "ok";
      try {
        await c.get("deps").db.execute(sql`select 1`);
      } catch {
        database = "unavailable";
      }
      return c.json(
        {
          status: "ok" as const,
          database,
          time: c.get("deps").now().toISOString(),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/session",
      tags: ["Session"],
      summary: "Who is signed in",
      responses: {
        200: {
          description: "Session",
          content: { "application/json": { schema: SessionInfo } },
        },
      },
    }),
    async (c) => c.json((await sessionInfo(c)) as never, 200),
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/session/persona",
      tags: ["Session"],
      summary:
        "Enter as a demo persona (Aisha, member; Ravi, librarian). No password; sets an HttpOnly session cookie.",
      request: {
        body: {
          required: true,
          content: {
            "application/json": {
              schema: z.object({ persona: z.enum(["aisha", "ravi"]) }),
            },
          },
        },
      },
      responses: {
        200: {
          description: "Signed in",
          content: { "application/json": { schema: SessionInfo } },
        },
        ...problemResponses(404, 429),
      },
    }),
    async (c) => {
      const deps = c.get("deps");
      if (!deps.demoMode)
        throw new ProblemError(
          404,
          "demo_disabled",
          "Demo sign-in is not available here",
        );
      await rateLimit(c, "signIn", clientIp(c));
      const { persona } = c.req.valid("json");
      const [m] = await deps.db
        .select()
        .from(member)
        .where(
          and(
            eq(member.libraryId, c.get("libraryId")),
            eq(member.demoPersona, persona),
          ),
        );
      if (!m?.userId || m.userId !== PERSONAS[persona].userId) {
        throw new ProblemError(
          404,
          "persona_not_found",
          "Demo persona not found",
          "Run pnpm db:seed.",
        );
      }
      const res = await deps.auth.api.signInDemoPersona({
        body: { userId: m.userId },
        headers: c.req.raw.headers,
        asResponse: true,
      });
      if (!res.ok)
        throw new ProblemError(
          502,
          "sign_in_failed",
          "Could not start a session",
        );
      forwardCookies(c, res);
      const { sessionId } = (await res.json()) as { sessionId: string };
      c.set("sessionId", sessionId);
      c.set("actor", {
        userId: m.userId,
        memberId: m.id,
        libraryId: m.libraryId,
        role: m.role,
        ageBand: m.ageBand,
        persona,
      });
      return c.json((await sessionInfo(c)) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/session/sign-out",
      tags: ["Session"],
      summary: "End the session and clear the cookie",
      responses: {
        200: {
          description: "Signed out",
          content: { "application/json": { schema: SessionInfo } },
        },
      },
    }),
    async (c) => {
      if (c.get("actor")) {
        const res = await c
          .get("deps")
          .auth.api.signOut({ headers: c.req.raw.headers, asResponse: true });
        forwardCookies(c, res);
      }
      return c.json({ signedIn: false, member: null }, 200);
    },
  );

  // Vercel Cron sends GET with `Authorization: Bearer $CRON_SECRET`. These are not in the docs.

  // The daily job, for every library: expired holds, overdue notices, privacy unlinking, then the outbox.
  app.get("/internal/daily", async (c) => {
    requireCron(c);
    const deps = c.get("deps");
    const now = deps.now();
    const libraries: Record<string, unknown>[] = [];
    let failed = false;
    for (const { id, slug } of await listLibraries(deps.db)) {
      const at = { libraryId: id, now };
      try {
        const done = await runDaily(deps.db, at);
        const notices = deps.sendNotice
          ? await deliverNotifications(deps.db, {
              ...at,
              send: deps.sendNotice,
            })
          : null;
        libraries.push({
          library: slug,
          ...done,
          notices,
          borrowedTogether: await refreshTogether(deps, id),
        });
      } catch (err) {
        // One library's trouble must not cost the others their night's work.
        failed = true;
        console.error("[daily]", slug, err);
        await deps.reportError?.(err, { kind: "daily" });
        libraries.push({ library: slug, failed: true });
      }
    }
    // 500, so the scheduler shows the run as failed.
    return c.json({ libraries }, failed ? 500 : 200);
  });

  app.get("/internal/demo-reset", async (c) => {
    const deps = c.get("deps");
    if (!deps.demoMode) throw new ProblemError(404, "not_found", "Not found");
    requireCron(c);
    const configured = process.env.DEMO_ANCHOR;
    const anchor =
      configured === "today"
        ? localDate(deps.now(), DEMO_TIMEZONE)
        : configured || DEMO_ANCHOR;
    const summary = await resetDemo(deps.db, { anchor });
    clearLibraryCache();
    return c.json({
      reset: true,
      anchor: summary.anchor,
      editions: summary.editions,
      copies: summary.copies,
    });
  });
}
