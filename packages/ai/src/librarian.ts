// One librarian turn (spec §3): route, try each provider (tools, ≤4 calls, 8 s to first chunk,
// 30 s total), fall back to the template. Yields intent → cards → text → proposal → done.
import { APICallError, isStepCount, streamText } from "ai";
import type { CircuitBreaker, FaultKind } from "./breaker";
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

/** A completed hold or renewal; only a turn that made a proposal may claim one. */
const CLAIM =
  /\b(I(?:'|’)?ve|I have|I) (?:filled in|filled out|made|placed|put|reserved|renewed|prepared)\b[^.?!]*\b(?:slip|hold|renewal|reservation)\b|\b(?:hold|reservation) (?:is|has been) (?:placed|made|confirmed)\b|\b(?:has been|is now) renewed\b/i;

/** Offers and questions ("Want me to fill in a slip?") claim nothing; statements might. */
function claimsAction(text: string): boolean {
  return text
    .split(/(?<=[.?!])\s+/)
    .some((s) => !s.trim().endsWith("?") && CLAIM.test(s));
}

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

/**
 * Provider-wide faults are hard: 429, 5xx, 401, 403, and network errors (the SDK raises those as
 * an APICallError with no status). Any other 4xx, and a non-API error part in the stream, are
 * ambiguous: one asker might provoke them.
 */
function faultKind(err: unknown, inStream: boolean): FaultKind {
  if (APICallError.isInstance(err)) {
    const status = err.statusCode;
    if (
      status === undefined ||
      status === 429 ||
      status === 401 ||
      status === 403 ||
      status >= 500
    )
      return "hard";
    return status >= 400 ? "ambiguous" : "hard";
  }
  return inStream ? "ambiguous" : "hard";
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
      const allowed = () => new Set(state.cards.keys());
      let filter = new TokenFilter(allowed);
      // Everything sent so far, and what the current step has sent: only the last step's
      // text is the answer; earlier steps are narration before tool calls.
      let text = "";
      let stepText = "";
      // Every attempt ends in exactly one of success, failure or release.
      let settled = false;
      // Set when the fault came as an error part; other throws (timeouts, setup) are hard.
      let fromStream = false;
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
          if (part.type === "start-step") {
            stepText = "";
          } else if (part.type === "finish-step") {
            const tail = filter.flush();
            filter = new TokenFilter(allowed);
            if (tail) {
              text += tail;
              stepText += tail;
              yield { type: "text", delta: tail };
            }
          } else if (
            part.type === "tool-result" &&
            state.cards.size !== cardsSent
          ) {
            cardsSent = state.cards.size;
            yield { type: "cards", items: [...state.cards.values()] };
          } else if (part.type === "text-delta") {
            const safe = filter.push(part.text);
            if (safe) {
              text += safe;
              stepText += safe;
              yield { type: "text", delta: safe };
            }
          } else if (part.type === "error") {
            fromStream = true;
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
          stepText += tail;
          yield { type: "text", delta: tail };
        }
        const answer = stepText;
        if (!answer.trim()) {
          // An asker might provoke an empty answer: count it, and end the turn with the template.
          o.breaker.failure(p.name, "ambiguous");
          settled = true;
          yield* fromTemplate(route, o.tools, text !== "");
          return;
        }
        if (claimsAction(answer) && state.proposals.length === 0) {
          // The model claimed a slip it never made: the template makes proposals properly.
          o.breaker.failure(p.name, "ambiguous");
          settled = true;
          yield* fromTemplate(route, o.tools, true);
          return;
        }
        if (answer !== text) yield { type: "replace", text: answer };
        o.breaker.success(p.name);
        settled = true;
        const ids = new Set(referencedIds(answer));
        const cards = [...state.cards.values()].filter((c) =>
          ids.has(c.workId),
        );
        yield* finish(cards, state.proposals, p.name);
        return;
      } catch (err) {
        o.breaker.failure(p.name, faultKind(err, fromStream));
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
