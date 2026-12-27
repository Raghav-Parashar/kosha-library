// Server-only configuration, read from the environment at request time (never at import time).
// Nothing here may use the NEXT_PUBLIC_ prefix.

import { type LibraryHosts, parseLibraryHosts } from "./library-hosts";

const DEV_SECRET = "kosha-dev-secret-do-not-use-in-production-0000";

export interface ServerConfig {
  circulationUrl: string | undefined;
  discoveryUrl: string | undefined;
  authSecret: string | undefined;
  baseURL: string;
  trustedOrigins: string[];
  /** Demo persona sign-in. On by default outside production; set KOSHA_DEMO_MODE to override. */
  demoMode: boolean;
  demoWritesPerDay: number;
  aiTurnsPerDay: number;
  /** The library served at every address not in `libraryHosts`. */
  librarySlug: string;
  libraryHosts: LibraryHosts;
  cronSecret: string | undefined;
  /** Resend (free tier) for notices. Both parts or nothing is sent. */
  email: { apiKey: string; from: string; apiUrl?: string } | undefined;
  /** Upstash Redis (free tier) for rate limits shared by every server instance. */
  redis: { url: string; token: string } | undefined;
  /** Sentry (free tier): server errors, without their messages. */
  sentryDsn: string | undefined;
  /** Langfuse (free tier): one trace a librarian turn, without its words. */
  langfuse: { url: string; secretKey: string; projectId: string } | undefined;
  /** "production", "preview" or "development", and the commit, for the monitors. */
  environment: string;
  release: string | undefined;
  production: boolean;
}

/** A whole number of turns; 0 turns live AI off (every ask gets the template). Else 30. */
function turnsPerDay(value: string | undefined): number {
  const n = value?.trim() ? Number(value) : Number.NaN;
  return Number.isInteger(n) && n >= 0 ? n : 30;
}

/** On Vercel the site knows its own address, so the first deploy works before anyone types it in. */
function vercelURL(env: NodeJS.ProcessEnv): string | undefined {
  const host =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL
      : env.VERCEL_ENV === "preview"
        ? env.VERCEL_BRANCH_URL || env.VERCEL_URL
        : undefined;
  return host ? `https://${host}` : undefined;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const production = env.NODE_ENV === "production";
  const baseURL =
    env.BETTER_AUTH_URL || vercelURL(env) || "http://localhost:3000";
  const demo = env.KOSHA_DEMO_MODE;
  const libraryHosts = parseLibraryHosts(env.KOSHA_LIBRARY_HOSTS);
  return {
    circulationUrl: env.DATABASE_URL_CIRCULATION || undefined,
    discoveryUrl: env.DATABASE_URL_DISCOVERY || undefined,
    // A fixed secret is fine for local development only; production refuses to start auth without one.
    authSecret: env.BETTER_AUTH_SECRET || (production ? undefined : DEV_SECRET),
    baseURL,
    trustedOrigins: [
      new URL(baseURL).origin,
      ...(env.KOSHA_TRUSTED_ORIGINS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      // Each library's own address may write to itself.
      ...Object.keys(libraryHosts).map(
        (h) => `${new URL(baseURL).protocol}//${h}`,
      ),
    ],
    demoMode: demo === undefined ? !production : demo === "true",
    demoWritesPerDay: Number(env.KOSHA_DEMO_WRITES_PER_DAY) || 20,
    aiTurnsPerDay: turnsPerDay(env.KOSHA_AI_TURNS_PER_DAY),
    librarySlug: env.KOSHA_LIBRARY_SLUG || "central",
    libraryHosts,
    cronSecret: env.CRON_SECRET || undefined,
    email:
      env.RESEND_API_KEY && env.KOSHA_EMAIL_FROM
        ? {
            apiKey: env.RESEND_API_KEY,
            from: env.KOSHA_EMAIL_FROM,
            // Only the end-to-end run sets this, to keep its messages on this machine.
            ...(env.RESEND_API_URL ? { apiUrl: env.RESEND_API_URL } : {}),
          }
        : undefined,
    redis:
      env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
        ? {
            url: env.UPSTASH_REDIS_REST_URL,
            token: env.UPSTASH_REDIS_REST_TOKEN,
          }
        : undefined,
    sentryDsn: env.SENTRY_DSN || undefined,
    langfuse:
      env.LANGFUSE_SECRET_KEY && env.LANGFUSE_PROJECT_ID
        ? {
            url: env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com",
            secretKey: env.LANGFUSE_SECRET_KEY,
            projectId: env.LANGFUSE_PROJECT_ID,
          }
        : undefined,
    environment: env.VERCEL_ENV || (production ? "production" : "development"),
    release: env.VERCEL_GIT_COMMIT_SHA || undefined,
    production,
  };
}
