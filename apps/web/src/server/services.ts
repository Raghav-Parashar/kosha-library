// One set of server services (database pool, auth) per server instance, shared by the
// /api/v1 handler and by Server Components. Server-only.
import type { Db } from "@kosha/core";
import { type Auth, createAuth } from "./auth";
import { readConfig, type ServerConfig } from "./config";
import { circulationDb, discoveryDb } from "./db";

export interface Services {
  config: ServerConfig;
  db: Db;
  discovery: ReturnType<typeof discoveryDb> | null;
  auth: Auth;
}

export type ServicesResult =
  | { ok: true; services: Services; key: string }
  | { ok: false; reason: string; key: string };

let cached: ServicesResult | undefined;

export function getServices(): ServicesResult {
  const config = readConfig();
  const key = JSON.stringify(config);
  if (cached?.key === key) return cached;
  if (!config.circulationUrl) {
    cached = {
      ok: false,
      reason: "Set DATABASE_URL_CIRCULATION (see docs/backend.md).",
      key,
    };
  } else if (!config.authSecret) {
    cached = { ok: false, reason: "Set BETTER_AUTH_SECRET.", key };
  } else {
    const db = circulationDb(config.circulationUrl);
    const auth = createAuth({
      db,
      secret: config.authSecret,
      baseURL: config.baseURL,
      trustedOrigins: config.trustedOrigins,
      secureCookies: config.production,
    });
    cached = {
      ok: true,
      key,
      services: {
        config,
        db,
        discovery: config.discoveryUrl
          ? discoveryDb(config.discoveryUrl)
          : null,
        auth,
      },
    };
  }
  return cached;
}
