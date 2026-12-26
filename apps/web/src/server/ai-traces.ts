// One trace per librarian turn to Langfuse (free tier), as OpenTelemetry JSON over plain HTTP.
// It says which model answered, how long it took, what it cost in tokens and which tools ran.
// Never the question, the answer, a book or who asked (spec §8, PII firewall). Server-only.
import { randomBytes } from "node:crypto";
import type { Attempt, Intent, Source } from "@kosha/ai";

const TIMEOUT_MS = 1500;

export interface AiTurn {
  intent: Intent | null;
  source: Source | "stopped";
  /** Answered from the recent answers, with no model call. */
  cached: boolean;
  startedAt: number;
  ms: number;
  attempts: Attempt[];
  tools: { tool: string; ok: boolean }[];
}
/** Never throws, and never waits longer than TIMEOUT_MS. */
export type TraceSink = (turn: AiTurn) => Promise<void>;

type Value = string | number | boolean;
const attribute = (key: string, value: Value) => ({
  key,
  value:
    typeof value === "string"
      ? { stringValue: value }
      : typeof value === "boolean"
        ? { boolValue: value }
        : { intValue: String(Math.round(value)) },
});
const nanos = (ms: number) => `${Math.round(ms)}000000`;
const hex = (bytes: number) => randomBytes(bytes).toString("hex");

/** The request body as sent. Exported so a test can hold it to what may leave the server. */
export function tracePayload(turn: AiTurn, environment: string) {
  const traceId = hex(16);
  const root = hex(8);
  const span = (
    spanId: string,
    name: string,
    start: number,
    ms: number,
    attributes: Record<string, Value>,
    parentSpanId?: string,
  ) => ({
    traceId,
    spanId,
    ...(parentSpanId ? { parentSpanId } : {}),
    name,
    kind: 1,
    startTimeUnixNano: nanos(start),
    endTimeUnixNano: nanos(start + ms),
    attributes: Object.entries({
      "langfuse.trace.name": "librarian-turn",
      "langfuse.environment": environment,
      ...attributes,
    }).map(([k, v]) => attribute(k, v)),
  });
  const m = "langfuse.observation.metadata";
  return {
    resourceSpans: [
      {
        resource: { attributes: [attribute("service.name", "kosha")] },
        scopeSpans: [
          {
            scope: { name: "kosha" },
            spans: [
              span(root, "librarian-turn", turn.startedAt, turn.ms, {
                "langfuse.observation.type": "agent",
                "langfuse.trace.metadata.intent": turn.intent ?? "none",
                "langfuse.trace.metadata.source": turn.source,
                "langfuse.trace.metadata.cached": turn.cached,
                "langfuse.trace.metadata.tools": turn.tools
                  .map((t) => (t.ok ? t.tool : `${t.tool} (failed)`))
                  .join(", "),
              }),
              ...turn.attempts.map((a) =>
                span(
                  hex(8),
                  a.provider,
                  a.startedAt,
                  a.ms,
                  {
                    "langfuse.observation.type": "generation",
                    "langfuse.observation.model.name": a.model,
                    "langfuse.observation.usage_details": JSON.stringify({
                      input: a.inputTokens,
                      output: a.outputTokens,
                    }),
                    "langfuse.observation.level":
                      a.outcome === "failed"
                        ? "ERROR"
                        : a.outcome === "rejected" || a.outcome === "empty"
                          ? "WARNING"
                          : "DEFAULT",
                    "langfuse.observation.status_message": a.status
                      ? `${a.outcome} (${a.status})`
                      : a.outcome,
                    ...(a.firstTextMs !== undefined
                      ? { [`${m}.first_text_ms`]: a.firstTextMs }
                      : {}),
                  },
                  root,
                ),
              ),
            ],
          },
        ],
      },
    ],
  };
}

export function langfuseSink(
  config: {
    url: string;
    secretKey: string;
    projectId: string;
    environment: string;
  },
  fetcher: typeof fetch = fetch,
): TraceSink {
  const url = `${config.url.replace(/\/$/, "")}/api/public/otel/v1/traces`;
  return async (turn) => {
    try {
      const res = await fetcher(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.secretKey}`,
          "langfuse-project-id": config.projectId,
          "x-langfuse-ingestion-version": "4",
          "content-type": "application/json",
        },
        body: JSON.stringify(tracePayload(turn, config.environment)),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) console.warn("[traces] not sent", { status: res.status });
    } catch (e) {
      console.warn("[traces] not sent", { name: (e as Error)?.name });
    }
  };
}
