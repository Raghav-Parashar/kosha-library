import type { OpenAPIHono } from "@hono/zod-openapi";
import type { CircuitBreaker, ProviderEntry } from "@kosha/ai";
import type { Actor, Db } from "@kosha/core";
import type { DiscoveryDb } from "@kosha/db";
import type { Auth } from "../auth";
import type { RateLimiter } from "./rate-limit";

export interface ApiDeps {
  db: Db;
  discovery: DiscoveryDb | null;
  auth: Auth;
  rateLimiter: RateLimiter;
  demoMode: boolean;
  demoWritesPerDay: number;
  /** The provider chain (empty means the template answers) and its breaker. */
  librarian: {
    providers: ProviderEntry[];
    breaker: CircuitBreaker;
    timeouts?: { firstChunkMs: number; totalMs: number };
  };
  aiTurnsPerDay: number;
  librarySlug: string;
  trustedOrigins: string[];
  cronSecret: string | undefined;
  now: () => Date;
}

export interface AppEnv {
  Variables: {
    deps: ApiDeps;
    /** From the Better Auth session only. Never from the request body, query or model output. */
    actor: Actor | null;
    sessionId: string | null;
    libraryId: string;
  };
}

export type App = OpenAPIHono<AppEnv>;
