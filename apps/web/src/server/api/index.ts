// Builds the API once per server instance from the environment. Server-only.
import {
  CircuitBreaker,
  embedderFromEnv,
  MemoryAnswerStore,
  providersFromEnv,
} from "@kosha/ai";
import { after } from "next/server";
import { langfuseSink } from "../ai-traces";
import { UpstashAnswerStore } from "../answer-store";
import { resendSender } from "../email";
import { sentryReporter } from "../error-reports";
import { isbnLookup } from "../isbn-lookup";
import { semanticSearch } from "../semantic";
import { getServices } from "../services";
import { subjectLookup } from "../subject-lookup";
import { API_BASE, createApi } from "./app";
import { problemResponse } from "./problem";
import { MemoryRateLimiter } from "./rate-limit";
import { UpstashRateLimiter } from "./upstash";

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
  const result = getServices();
  if (cached?.key === result.key) return cached.handle;
  let handle: Handler;
  if (!result.ok) {
    handle = unconfigured(result.reason);
  } else {
    const { config, db, discovery, auth } = result.services;
    const app = createApi({
      db,
      discovery,
      auth,
      rateLimiter: config.redis
        ? new UpstashRateLimiter(config.redis)
        : new MemoryRateLimiter(),
      demoMode: config.demoMode,
      demoWritesPerDay: config.demoWritesPerDay,
      librarian: {
        providers: providersFromEnv(process.env),
        breaker: new CircuitBreaker(),
      },
      aiTurnsPerDay: config.aiTurnsPerDay,
      answers: config.redis
        ? new UpstashAnswerStore(config.redis)
        : new MemoryAnswerStore(),
      trace: config.langfuse
        ? langfuseSink({ ...config.langfuse, environment: config.environment })
        : undefined,
      reportError: config.sentryDsn
        ? sentryReporter({
            dsn: config.sentryDsn,
            environment: config.environment,
            release: config.release,
          })
        : undefined,
      librarySlug: config.librarySlug,
      libraryHosts: config.libraryHosts,
      trustedOrigins: config.trustedOrigins,
      cronSecret: config.cronSecret,
      sendNotice: config.email ? resendSender(config.email) : undefined,
      now: () => new Date(),
      // Keeps the function alive until the work is done, without holding the answer for it.
      defer: (work) => after(() => work),
      isbnLookup,
      subjectLookup,
      semantic: semanticSearch(discovery, embedderFromEnv(process.env)),
    });
    handle = (req) => app.fetch(req);
  }
  cached = { key: result.key, handle };
  return handle;
}
