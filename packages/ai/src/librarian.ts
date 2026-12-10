// One librarian turn (spec §3): route, try each provider (tools, ≤4 calls, 8 s to first chunk,
// 30 s total), fall back to the template. Yields intent → cards → text → proposal → done.
import { APICallError, isStepCount, streamText } from "ai";
import type { CircuitBreaker, FaultKind } from "./breaker";
import { mentionedDays } from "./dates";
import { INSTRUCTIONS, modelMessages } from "./prompt";
import type { ProviderEntry } from "./providers";
import { type Route, routeMessage } from "./router";
import { cleanText, LIMITS } from "./sanitise";
import { templateAnswer } from "./template";
import { referencedIds, TokenFilter } from "./tokens";
import { librarianToolSet, newTurnState, type TurnState } from "./tools";
import type {
  BookCard,
  LibrarianEvent,
  LibrarianTools,
  Proposal,
  Source,
  Turn,
} from "./types";

export const TIMEOUTS = { firstChunkMs: 8_000, totalMs: 30_000 };
export const MAX_STEPS = 3;

// The false-claim check: an answer may say a hold or renewal is done only if this turn made the
// matching proposal. Checked sentence by sentence (never split at commas, so "I've, as you asked,
// placed a hold" stays whole). An offer never excuses a claim; instead the patterns below only
// match a completed action, so offers do not match them in the first place.
const SENTENCE = /[.?!;](?=\s|$)|\s-\s/;
const ACTED =
  "(filled in|filled out|made|placed|put|reserved|renewed|prepared|set up|submitted|held|booked|arranged|added)";
// Between the subject and the verb, a modal ("I can put", "I’ll put", "I'd be happy to put")
// makes it an offer, not a done thing.
const NO_MODAL =
  "(?:(?!\\b(?:can|could|will|would|shall|should|may|might|ll|d)\\b)[^.?!;])*";
const DONE_BY_ME = new RegExp(
  // Not an inverted question ("Shall I put…"); not an infinitive ("want me to put…").
  "(?<!\\b(?:shall|should|can|could|will|would|do|did|may|might)\\s+)" +
    `\\b(I(?:'|’)?ve|I have|I|we(?:'|’)?ve|we have|done)\\b${NO_MODAL}` +
    `(?<!\\bto\\s)\\b${ACTED}\\b[^.?!;]*\\b(slip|hold|renewal|reservation|it)\\b`,
  "i",
);
const PASSIVE =
  /\b(hold|reservation|renewal)\b[^.?!;]*\b(is|has been|was)?\s*(placed|made|confirmed|done|set up)\b|\b(has been|is now|was) renewed\b/i;
const HOLD_WORDS = /\b(hold|reservation|reserved|held|booked)\b/i;
const RENEW_WORDS = /\brenew/i;

/** True when the answer claims a hold or renewal that no proposal of the same kind backs. */
export function unbackedClaim(text: string, proposals: Proposal[]): boolean {
  const made = new Set(proposals.map((p) => p.kind));
  return text.split(SENTENCE).some((sentence) => {
    if (!DONE_BY_ME.test(sentence) && !PASSIVE.test(sentence)) return false;
    const hold = HOLD_WORDS.test(sentence);
    const renew = RENEW_WORDS.test(sentence);
    // A claim naming only a slip (or "it") is backed by any proposal.
    if (!hold && !renew) return made.size === 0;
    return (hold && !made.has("hold")) || (renew && !made.has("renew"));
  });
}

/** What to do with a model's final answer. */
export type Verdict = "ok" | "fault" | "no-results";

/**
 * Judges the final answer (spec §7 step 3). It is a fault when:
 * - it lost a token to the filter (a book no tool returned this turn, often an id from history),
 *   so the sentence reads broken;
 * - it claims a hold or renewal that no proposal of the same kind backs;
 * - it names a day no tool returned this turn (an invented due date);
 * - it is a library answer (any intent but general) that is not grounded: no tool ran, or it
 *   names no book a tool returned. Plain-text titles can't be checked, so a library answer must
 *   carry at least one real token.
 * An ungrounded answer after tools that found nothing is "no-results": the template answers, but
 * an honest "I couldn't find that" is no fault of the provider.
 */
export function acceptable(
  answer: string,
  route: Route,
  state: TurnState,
  droppedTokens: number,
): Verdict {
  if (droppedTokens > 0) return "fault";
  if (unbackedClaim(answer, state.proposals)) return "fault";
  if (mentionedDays(answer).some((d) => !state.dates.has(d))) return "fault";
  if (route.intent === "general") return "ok";
  if (state.calls === 0) return "fault";
  if (referencedIds(answer).some((id) => state.cards.has(id))) return "ok";
  return state.cards.size === 0 && state.proposals.length === 0
    ? "no-results"
    : "fault";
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
      // Tokens the filter dropped from the current step: the final step's count judges the answer.
      let stepDropped = 0;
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
          // Three steps keep one ask inside Groq's free-tier input-token budget.
          stopWhen: isStepCount(MAX_STEPS),
          // A library question is looked up before it is answered; later steps choose freely.
          prepareStep: ({ stepNumber }) =>
            stepNumber === 0 && route.intent !== "general"
              ? { toolChoice: "required" }
              : {},
          maxRetries: 0,
          temperature: 0.3,
          timeout: o.timeouts ?? TIMEOUTS,
          ...(o.signal ? { abortSignal: o.signal } : {}),
        });
        let cardsSent = 0;
        for await (const part of result.stream) {
          if (part.type === "start-step") {
            stepText = "";
            stepDropped = 0;
          } else if (part.type === "finish-step") {
            const tail = filter.flush();
            stepDropped += filter.dropped;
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
        stepDropped += filter.dropped;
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
        const verdict = acceptable(answer, route, state, stepDropped);
        if (verdict !== "ok") {
          // One verdict per turn: one replace, the template answers. Only a fault is the
          // provider's; an empty search answered honestly is not.
          if (verdict === "fault") o.breaker.failure(p.name, "ambiguous");
          else o.breaker.success(p.name);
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
