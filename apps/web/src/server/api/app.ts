// The /api/v1 application: Hono + zod-openapi, mounted by one Next route handler.
import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiDeps, App, AppEnv } from "./context";
import { originCheck, resolveActor } from "./guards";
import {
  type Problem,
  ProblemError,
  problemFrom,
  problemResponse,
} from "./problem";
import { registerAccounts } from "./routes/accounts";
import { registerAi } from "./routes/ai";
import { registerCatalog } from "./routes/catalog";
import { registerCirculation } from "./routes/circulation";
import { registerDesk } from "./routes/desk";
import { registerDrafts } from "./routes/drafts";
import { registerMcp } from "./routes/mcp";
import { registerPrivacy } from "./routes/privacy";
import { registerReports } from "./routes/reports";
import { registerSystem } from "./routes/system";

export const API_BASE = "/api/v1";

export function createApi(deps: ApiDeps): App {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const p: Problem = {
          type: "urn:kosha:problem:validation_failed",
          title: "Invalid request",
          status: 422,
          instance: new URL(c.req.url).pathname,
          code: "validation_failed",
          errors: result.error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        };
        return problemResponse(p);
      }
    },
  }).basePath(API_BASE) as unknown as App;

  app.use("*", async (c, next) => {
    c.set("deps", deps);
    await next();
    c.header("cache-control", c.res.headers.get("cache-control") ?? "no-store");
  });
  app.use("*", originCheck);

  // Better Auth's own endpoints (get-session, sign-out, …) live under /api/v1/auth.
  app.on(["GET", "POST"], "/auth/*", (c) => deps.auth.handler(c.req.raw));

  app.doc31("/openapi.json", {
    openapi: "3.1.0",
    info: {
      title: "Kosha Library API",
      version: "1.0.0",
      description:
        "Circulation and catalogue API. Errors are RFC 9457 problem+json; lists use cursor pagination; mutations accept an Idempotency-Key (required for checkout). Identity comes only from the session cookie.",
    },
    servers: [{ url: "/" }],
  });
  app.openAPIRegistry.registerComponent("securitySchemes", "session", {
    type: "apiKey",
    in: "cookie",
    name: "kosha.session_token",
    description: "HttpOnly session cookie set by POST /api/v1/session/persona",
  });

  app.use("*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (
      path === `${API_BASE}/openapi.json` ||
      path.startsWith(`${API_BASE}/auth/`)
    )
      return next();
    return resolveActor(c, next);
  });

  registerSystem(app);
  registerAccounts(app);
  registerCatalog(app);
  registerCirculation(app);
  registerDesk(app);
  registerDrafts(app);
  registerPrivacy(app);
  registerReports(app);
  registerAi(app);
  registerMcp(app);

  app.notFound((c) =>
    problemResponse({
      type: "urn:kosha:problem:not_found",
      title: "Not found",
      status: 404,
      instance: new URL(c.req.url).pathname,
      code: "not_found",
    }),
  );
  app.onError(async (err, c) => {
    const p = problemFrom(err, new URL(c.req.url).pathname);
    if (p.status >= 500 && !(err instanceof ProblemError)) {
      console.error("[api]", err);
      await deps.reportError?.(err, {
        kind: "api",
        method: c.req.method,
        path: c.req.path,
      });
    }
    const headers: Record<string, string> = {};
    if (p.status === 429 && typeof p.retryAfterSeconds === "number") {
      headers["retry-after"] = String(p.retryAfterSeconds);
    }
    return problemResponse(p, headers);
  });
  return app;
}
