// One librarian turn (spec §3): route, try each provider (tools, ≤4 calls, 8 s to first chunk,
// 30 s total), fall back to the template. Yields intent → cards → text → proposal → done.
import { APICallError, isStepCount, streamText } from "ai";
import type { CircuitBreaker } from "./breaker";
import { INSTRUCTIONS, modelMessages } from "./prompt";
import type { ProviderEntry } from "./providers";
import { type Route, routeMessage } from "./router";
import { cleanText, LIMITS } from "./sanitise";
import { templateAnswer } from "./template";
import { referencedIds, TokenFilter } from "./tokens";
import { librarianToolSet, MAX_TOOL_CALLS, newTurnState } from "./tools";
import type {
  BookCard,
  LibrarianEvent,
  LibrarianTools,
  Proposal,
  Source,
  Turn,
} from "./types";

export const TIMEOUTS = { firstChunkMs: 8_000, totalMs: 30_000 };

export interface LibrarianOptions {
  providers: ProviderEntry[];
  breaker: CircuitBreaker;
  tools: LibrarianTools;
  message: string;
  history?: Turn[] | undefined;
  /** Guided demo questions and spent budgets skip the models. */
  forceTemplate?: boolean | undefined;
  timeouts?: { firstChunkMs: number; totalMs: number } | undefined;
  signal?: AbortSignal | undefined;
}

/** Rate limits and server errors open the breaker; so do timeouts and network failures. */
class EmptyAnswerError extends Error {}

function isTransient(err: unknown): boolean {
  if (err instanceof EmptyAnswerError) return false;
  if (APICallError.isInstance(err)) {
    const s = err.statusCode ?? 0;
    return s === 429 || s >= 500;
  }
  return true;
}

function* finish(
  cards: BookCard[],
  proposals: Proposal[],
  source: Source,
): Generator<LibrarianEvent> {
  yield { type: "cards", items: cards };
  for (const proposal of proposals) yield { type: "proposal", proposal };
  yield { type: "done", source };
}

async function* fromTemplate(
  route: Route,
  tools: LibrarianTools,
  replacing: boolean,
): AsyncGenerator<LibrarianEvent> {
  const t = await templateAnswer(route, tools);
  if (replacing) {
    yield { type: "replace", text: t.text };
    yield* finish(t.cards, t.proposals, "template");
    return;
  }
  yield { type: "cards", items: t.cards };
  yield { type: "text", delta: t.text };
  for (const proposal of t.proposals) yield { type: "proposal", proposal };
  yield { type: "done", source: "template" };
}

export async function* runLibrarian(
  o: LibrarianOptions,
): AsyncGenerator<LibrarianEvent> {
  const message = cleanText(o.message, LIMITS.text);
  const route = routeMessage(message);
  yield { type: "intent", intent: route.intent };

  if (!o.forceTemplate) {
    for (const p of o.providers) {
      if (!o.breaker.canTry(p.name)) continue;
      const state = newTurnState();
      const filter = new TokenFilter(() => new Set(state.cards.keys()));
      let text = "";
      // Every attempt ends in exactly one of success, failure or release.
      let settled = false;
      try {
        const result = streamText({
          model: p.model,
          instructions: INSTRUCTIONS,
          messages: modelMessages(o.history ?? [], message),
          tools: librarianToolSet(o.tools, state),
          stopWhen: isStepCount(MAX_TOOL_CALLS + 1),
          maxRetries: 0,
          temperature: 0.3,
          timeout: o.timeouts ?? TIMEOUTS,
          ...(o.signal ? { abortSignal: o.signal } : {}),
        });
        let cardsSent = 0;
        for await (const part of result.stream) {
          if (part.type === "tool-result" && state.cards.size !== cardsSent) {
            cardsSent = state.cards.size;
            yield { type: "cards", items: [...state.cards.values()] };
          } else if (part.type === "text-delta") {
            const safe = filter.push(part.text);
            if (safe) {
              text += safe;
              yield { type: "text", delta: safe };
            }
          } else if (part.type === "error") {
            throw part.error;
          } else if (part.type === "abort") {
            if (o.signal?.aborted) {
              // The caller went away: nothing more to say, and no verdict on the provider.
              o.breaker.release(p.name);
              settled = true;
              return;
            }
            throw new Error("stream aborted (timeout)");
          }
        }
        const tail = filter.flush();
        if (tail) {
          text += tail;
          yield { type: "text", delta: tail };
        }
        if (!text.trim()) throw new EmptyAnswerError("empty answer");
        o.breaker.success(p.name);
        settled = true;
        const ids = new Set(referencedIds(text));
        const cards = [...state.cards.values()].filter((c) =>
          ids.has(c.workId),
        );
        yield* finish(cards, state.proposals, p.name);
        return;
      } catch (err) {
        if (isTransient(err)) o.breaker.failure(p.name);
        else o.breaker.release(p.name);
        settled = true;
        if (text) {
          yield* fromTemplate(route, o.tools, true);
          return;
        }
      } finally {
        // The consumer abandoned the generator mid-attempt.
        if (!settled) o.breaker.release(p.name);
      }
    }
  }
  yield* fromTemplate(route, o.tools, false);
}
