// Splits the librarian's text into prose and book references. Books come only from the cards the
// server sent for this turn; a token without a card is dropped (spec §3).
import type { BookCard } from "@kosha/ai";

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
