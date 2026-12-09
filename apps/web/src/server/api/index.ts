// Builds the API once per server instance from the environment. Server-only.
import { createAuth } from "../auth";
import { readConfig } from "../config";
import { circulationDb, discoveryDb } from "../db";
import { API_BASE, createApi } from "./app";
import { problemResponse } from "./problem";
import { MemoryRateLimiter } from "./rate-limit";

type Handler = (req: Request) => Response | Promise<Response>;
let cached: { key: string; handle: Handler } | undefined;

/** Without a database the API still answers /health and explains what is missing. */
function unconfigured(reason: string): Handler {
  return (req) => {
    const path = new URL(req.url).pathname;
    if (path === `${API_BASE}/health`) {
      return Response.json({
        status: "ok",
        database: "unavailable",
        time: new Date().toISOString(),
      });
    }
    return problemResponse({
      type: "urn:kosha:problem:not_configured",
      title: "The API is not configured",
      status: 503,
      detail: reason,
      instance: path,
      code: "not_configured",
    });
  };
}

export function getApiHandler(): Handler {
  const config = readConfig();
  const key = JSON.stringify(config);
  if (cached?.key === key) return cached.handle;
  let handle: Handler;
  if (!config.circulationUrl) {
    handle = unconfigured(
      "Set DATABASE_URL_CIRCULATION (see docs/backend.md).",
    );
  } else if (!config.authSecret) {
    handle = unconfigured("Set BETTER_AUTH_SECRET.");
  } else {
    const db = circulationDb(config.circulationUrl);
    const auth = createAuth({
      db,
      secret: config.authSecret,
      baseURL: config.baseURL,
      trustedOrigins: config.trustedOrigins,
      secureCookies: config.production,
    });
    const app = createApi({
      db,
      discovery: config.discoveryUrl ? discoveryDb(config.discoveryUrl) : null,
      auth,
      rateLimiter: new MemoryRateLimiter(),
      demoMode: config.demoMode,
      demoWritesPerDay: config.demoWritesPerDay,
      librarySlug: config.librarySlug,
      trustedOrigins: config.trustedOrigins,
      cronSecret: config.cronSecret,
      now: () => new Date(),
    });
    handle = (req) => app.fetch(req);
  }
  cached = { key, handle };
  return handle;
}
