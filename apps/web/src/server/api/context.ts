import type { OpenAPIHono } from "@hono/zod-openapi";
import type { AnswerStore, CircuitBreaker, ProviderEntry } from "@kosha/ai";
import type {
  Actor,
  Db,
  IsbnLookup,
  Passwords,
  Sender,
  SubjectLookup,
} from "@kosha/core";
import type { DiscoveryDb } from "@kosha/db";
import type { TraceSink } from "../ai-traces";
import type { Auth } from "../auth";
import type { ErrorReporter } from "../error-reports";
import type { LibraryHosts } from "../library-hosts";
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
  /** Recent librarian answers. Absent: every live question costs a model call. */
  answers?: AnswerStore | undefined;
  /** One trace a librarian turn (see server/ai-traces.ts). Absent: none. */
  trace?: TraceSink | undefined;
  /** Unexpected errors (see server/error-reports.ts). Absent: the log only. */
  reportError?: ErrorReporter | undefined;
  librarySlug: string;
  /** Other libraries by address (see server/library-hosts.ts). */
  libraryHosts?: LibraryHosts | undefined;
  trustedOrigins: string[];
  cronSecret: string | undefined;
  /** Work ids close in meaning to a query. Absent: search goes by words alone. */
  semantic?: ((q: string) => Promise<string[]>) | undefined;
  /** Sends one notice. Absent: notices wait in the outbox. */
  sendNotice?: Sender | undefined;
  now: () => Date;
  /** Runs work after the response has gone (Next's `after`). Absent: it is awaited. */
  defer?: ((work: Promise<unknown>) => void) | undefined;
  /** The least a password-link request takes (tests pass 0). */
  resetFloorMs?: number | undefined;
  /** How passwords are hashed. Absent: Better Auth's scrypt (tests pass a quick one). */
  passwords?: Passwords | undefined;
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
