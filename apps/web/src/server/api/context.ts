import type { OpenAPIHono } from "@hono/zod-openapi";
import type { CircuitBreaker, ProviderEntry } from "@kosha/ai";
import type { Actor, Db, IsbnLookup, Sender, SubjectLookup } from "@kosha/core";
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
  /** Work ids close in meaning to a query. Absent: search goes by words alone. */
  semantic?: ((q: string) => Promise<string[]>) | undefined;
  /** Sends one notice. Absent: notices wait in the outbox. */
  sendNotice?: Sender | undefined;
  now: () => Date;
  /** ISBN lookup for catalogue drafts (see server/isbn-lookup.ts). Absent: nothing is found. */
  isbnLookup?: IsbnLookup;
  /** Authorised subject headings (see server/subject-lookup.ts). Absent: subjects file as given. */
  subjectLookup?: SubjectLookup;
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
