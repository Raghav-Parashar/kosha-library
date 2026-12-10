// The real API (Hono + Better Auth) over PGlite with the demo seed.
import { randomBytes } from "node:crypto";
import { CircuitBreaker } from "@kosha/ai";
import { type Db, startOfLocalDay } from "@kosha/core";
import { DEMO_ANCHOR, DEMO_TIMEZONE, seedDemo } from "@kosha/core/demo";
import { createTestCirculationDb } from "@kosha/db/testing";
import { createApi } from "@/server/api/app";
import type { ApiDeps } from "@/server/api/context";
import { clearLibraryCache } from "@/server/api/guards";
import { noRateLimit } from "@/server/api/rate-limit";
import { createAuth } from "@/server/auth";

export const ORIGIN = "http://localhost:3000";

export function demoNow(days = 0, hour = 10): Date {
  return new Date(
    startOfLocalDay(DEMO_ANCHOR, DEMO_TIMEZONE).getTime() +
      (days * 24 + hour) * 3_600_000,
  );
}

export async function apiHarness(overrides: Partial<ApiDeps> = {}) {
  clearLibraryCache();
  const t = await createTestCirculationDb();
  const db = t.db as unknown as Db;
  const seed = await seedDemo(db);
  const auth = createAuth({
    db: t.db,
    // A fresh random secret per test run: nothing secret-shaped lives in the repo.
    secret: randomBytes(32).toString("hex"),
    baseURL: ORIGIN,
    trustedOrigins: [ORIGIN],
    secureCookies: false,
  });
  const deps: ApiDeps = {
    db,
    discovery: null,
    auth,
    rateLimiter: noRateLimit,
    demoMode: true,
    demoWritesPerDay: 50,
    librarian: { providers: [], breaker: new CircuitBreaker() },
    aiTurnsPerDay: 50,
    librarySlug: "central",
    trustedOrigins: [ORIGIN],
    cronSecret: undefined,
    now: () => demoNow(),
    ...overrides,
  };
  const app = createApi(deps);

  async function call(
    method: string,
    path: string,
    opts: {
      body?: unknown;
      cookie?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    const headers: Record<string, string> = { origin: ORIGIN, ...opts.headers };
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    const res = await app.request(`${ORIGIN}/api/v1${path}`, {
      method,
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    // biome-ignore lint/suspicious/noExplicitAny: test convenience
    return { res, status: res.status, json: json as any };
  }

  async function signIn(persona: "aisha" | "ravi") {
    const r = await call("POST", "/session/persona", { body: { persona } });
    if (r.status !== 200)
      throw new Error(`sign-in failed: ${r.status} ${JSON.stringify(r.json)}`);
    const cookie = r.res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    return { cookie, setCookie: r.res.headers.getSetCookie(), body: r.json };
  }

  return { app, db, seed, call, signIn, close: t.close };
}
