// A scripted mock model for tests: each doStream call plays the next step.
import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

export interface ScriptStep {
  /** Tool calls for this step; the step then ends with finish reason tool-calls. */
  tools?: { name: string; input: unknown }[];
  /** Text for this step, streamed word by word before any tool calls. */
  text?: string;
  /** Emit an error part after this many words of `text`. */
  failAfterWords?: number;
}

const usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const finish = (unified: "stop" | "tool-calls") => ({
  type: "finish",
  finishReason: { unified, raw: undefined },
  logprobs: undefined,
  usage,
});

export function scriptedModel(
  steps: ScriptStep[],
  opts: { throwOnCall?: Error; delayMs?: number; chunkDelayMs?: number } = {},
) {
  const prompts: unknown[] = [];
  /** Every doStream call's options (prompt, tools, toolChoice…), in order. */
  const calls: { prompt: unknown; toolChoice?: unknown }[] = [];
  let i = 0;
  const model = new MockLanguageModelV4({
    doStream: async (options: { prompt: unknown; toolChoice?: unknown }) => {
      prompts.push(options.prompt);
      calls.push(options);
      if (opts.throwOnCall) throw opts.throwOnCall;
      const step = steps[Math.min(i++, steps.length - 1)] ?? {};
      const chunks: unknown[] = [];
      // Text first (narration, when the step also calls tools), then any tool calls.
      if (step.text !== undefined || !step.tools?.length) {
        chunks.push({ type: "text-start", id: "t" });
        const words = (step.text ?? "").split(/(?<= )/);
        words.forEach((w, k) => {
          if (step.failAfterWords === k)
            chunks.push({ type: "error", error: new Error("stream broke") });
          chunks.push({ type: "text-delta", id: "t", delta: w });
        });
        chunks.push({ type: "text-end", id: "t" });
      }
      for (const [k, t] of (step.tools ?? []).entries()) {
        chunks.push({
          type: "tool-call",
          toolCallId: `call-${i}-${k}`,
          toolName: t.name,
          input: JSON.stringify(t.input),
        });
      }
      chunks.push(finish(step.tools?.length ? "tool-calls" : "stop"));
      return {
        stream: simulateReadableStream({
          chunks,
          initialDelayInMs: opts.delayMs ?? 0,
          chunkDelayInMs: opts.chunkDelayMs ?? 0,
        }),
      } as never;
    },
  } as never);
  return { model, prompts, calls };
}

export function rateLimited(): Error {
  return apiError(429, "Rate limit");
}

export function unauthorised(): Error {
  return apiError(401, "Invalid API key");
}

/** An API error as the SDK raises it; no status means the connection failed. */
export function apiError(
  statusCode: number | undefined,
  message: string,
): Error {
  return new APICallError({
    message,
    url: "https://api.groq.com/openai/v1/chat/completions",
    requestBodyValues: {},
    ...(statusCode === undefined ? {} : { statusCode }),
    isRetryable: statusCode === undefined || statusCode === 429,
  });
}
