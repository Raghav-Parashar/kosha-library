// Splits the librarian's text into prose and book references. Books come only from the cards the
// server sent for this turn; a token without a card is dropped (spec §3).
import type { BookCard, Turn } from "@kosha/ai";

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "book"; card: BookCard };

const TOKEN = /\[\[work:([^\]\s]{1,120})\]\]/g;

export function answerSegments(
  text: string,
  cards: ReadonlyMap<string, BookCard>,
): Segment[] {
  const clean = text.replace(/\[\[[^\]]*$/, "");
  const out: Segment[] = [];
  let last = 0;
  for (const m of clean.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ kind: "text", text: clean.slice(last, at) });
    const card = cards.get(m[1] as string);
    if (card) out.push({ kind: "book", card });
    last = at + m[0].length;
  }
  if (last < clean.length) out.push({ kind: "text", text: clean.slice(last) });
  // Merge neighbouring text left by dropped tokens.
  return out.reduce<Segment[]>((acc, s) => {
    const prev = acc.at(-1);
    if (s.kind === "text" && prev?.kind === "text") prev.text += s.text;
    else acc.push(s.kind === "text" ? { ...s } : s);
    return acc;
  }, []);
}

/**
 * The answer as plain text for the next turn's history: titles in place of tokens, so the model
 * sees no ids it might reuse without looking them up again. Tokens with no card are dropped.
 */
export function historyText(
  text: string,
  cards: ReadonlyMap<string, BookCard>,
): string {
  return answerSegments(text, cards)
    .map((s) => (s.kind === "text" ? s.text : s.card.title))
    .join("")
    .replace(/ {2,}/g, " ")
    .replace(/ ([,.;:!?])/g, "$1")
    .trim();
}

/** ChatBody limits: at most 6 turns of at most 1,000 characters each. */
export const HISTORY_TURNS = 6;
export const TURN_CHARS = 1000;

/**
 * The history after one answered ask. An answer that is empty once its tokens are set as titles
 * adds nothing, not even the question: the model would see an empty librarian turn.
 */
export function withTurn(
  history: Turn[],
  asked: string,
  answer: string,
  cards: ReadonlyMap<string, BookCard>,
): Turn[] {
  const reply = historyText(answer, cards).slice(0, TURN_CHARS);
  if (!reply) return history;
  return [
    ...history,
    { role: "member" as const, text: asked },
    { role: "librarian" as const, text: reply },
  ].slice(-HISTORY_TURNS);
}
