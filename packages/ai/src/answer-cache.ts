// Recent answers (spec §7): a repeated question is answered again without a model call.
//
// What a book's record says can change between two askings, so an answer is kept with a fingerprint of
// every book it names, and is used again only while each one still reads exactly the same. An answer
// that rests on the asker (their loans, their holds, a slip) or on earlier messages is never kept.
//
// Questions match on their words, not their meaning: "Is Emma available?" and "Is Persuasion
// available?" mean nearly the same thing to an embedding, and must never share an answer.
import { createHash } from "node:crypto";
import { z } from "zod";
import { mentionedDates } from "./dates";
import { INSTRUCTIONS } from "./prompt";
import type { ProviderEntry } from "./providers";
import { referencedIds } from "./tokens";
import type { TurnState } from "./tools";
import type { BookCard, Intent, LibrarianTools, WorkDetail } from "./types";

export const ANSWER_TTL_MS = 60 * 60_000;
/** An answer naming more books than this costs too many lookups to check again. */
const MAX_BOOKS = 5;
const KEPT: ReadonlySet<Intent> = new Set([
  "find",
  "recommend",
  "availability",
]);

/** Where answers are kept. It may lose or refuse anything: a miss only costs a model call. */
export interface AnswerStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttlMs: number): Promise<void>;
}

export interface AnswerCache {
  store: AnswerStore;
  /** Whose shelves the answer describes: the library and the reader's age band. */
  scope: string;
}

const Kept = z.object({
  source: z.enum(["claude", "groq", "gemini", "cloudflare"]),
  text: z.string().min(1).max(8000),
  books: z
    .array(z.tuple([z.string(), z.string()]))
    .min(1)
    .max(MAX_BOOKS),
});

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const RULES = sha(INSTRUCTIONS).slice(0, 12);

/** Hashed: the member's words don't sit in another service as a key. */
export function answerKey(scope: string, intent: Intent, message: string) {
  const words = message
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[?!.,;:"“”]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return sha(JSON.stringify([RULES, scope, intent, words]));
}

const fingerprint = (d: WorkDetail) =>
  sha(JSON.stringify([d.card, d.wait])).slice(0, 24);

const sameCounts = (a: BookCard, b: BookCard) =>
  JSON.stringify(Object.entries(a.availability).sort()) ===
  JSON.stringify(Object.entries(b.availability).sort());

/** The kept answer with its books as they stand now, or null. Never throws. */
export async function recallAnswer(
  cache: AnswerCache,
  intent: Intent,
  message: string,
  tools: LibrarianTools,
): Promise<{
  source: ProviderEntry["name"];
  text: string;
  cards: BookCard[];
} | null> {
  if (!KEPT.has(intent)) return null;
  try {
    const hit = Kept.safeParse(
      await cache.store.get(answerKey(cache.scope, intent, message)),
    );
    if (!hit.success) return null;
    const { source, text, books } = hit.data;
    const now = await Promise.all(books.map(([id]) => tools.getWork(id)));
    const cards: BookCard[] = [];
    for (const [i, d] of now.entries()) {
      if (!d || fingerprint(d) !== books[i]?.[1]) return null;
      cards.push(d.card);
    }
    // The books checked must be the books named, whatever the store handed back.
    const checked = new Set(cards.map((c) => c.workId));
    if (referencedIds(text).some((id) => !checked.has(id))) return null;
    return { source, text, cards };
  } catch {
    return null;
  }
}

/** Keeps an accepted answer, if it would be as true for the next person who asks. Never throws. */
export async function keepAnswer(
  cache: AnswerCache,
  intent: Intent,
  message: string,
  answer: { source: ProviderEntry["name"]; text: string },
  state: TurnState,
  tools: LibrarianTools,
): Promise<void> {
  if (!KEPT.has(intent) || state.personal) return;
  if (mentionedDates(answer.text).length > 0) return;
  const ids = [...new Set(referencedIds(answer.text))];
  if (ids.length === 0 || ids.length > MAX_BOOKS) return;
  try {
    const details = await Promise.all(ids.map((id) => tools.getWork(id)));
    const books: [string, string][] = [];
    for (const [i, d] of details.entries()) {
      const seen = state.cards.get(ids[i] as string);
      // A copy moved while the answer was being written: it is already out of date.
      if (!d || !seen || !sameCounts(d.card, seen)) return;
      books.push([ids[i] as string, fingerprint(d)]);
    }
    // Each wait the model was given must belong to a book that will be checked again.
    const covered = state.waits.every((w) =>
      details.some(
        (d) =>
          d?.wait?.lowDays === w.low &&
          d.wait.highDays === w.high &&
          d.wait.isDemo === w.isDemo,
      ),
    );
    if (!covered) return;
    await cache.store.set(
      answerKey(cache.scope, intent, message),
      { ...answer, books } satisfies z.infer<typeof Kept>,
      ANSWER_TTL_MS,
    );
  } catch {
    // Not kept: the next asker costs a model call, nothing more.
  }
}

/** Keeps answers in this server instance's memory, oldest out first. */
export class MemoryAnswerStore implements AnswerStore {
  private readonly kept = new Map<string, { value: unknown; until: number }>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly max = 500,
  ) {}

  async get(key: string) {
    const hit = this.kept.get(key);
    if (!hit) return null;
    if (hit.until > this.now()) return hit.value;
    this.kept.delete(key);
    return null;
  }

  async set(key: string, value: unknown, ttlMs: number) {
    this.kept.delete(key);
    this.kept.set(key, { value, until: this.now() + ttlMs });
    if (this.kept.size > this.max)
      this.kept.delete(this.kept.keys().next().value as string);
  }
}
