import type { BookCard } from "@kosha/ai";
import { describe, expect, it } from "vitest";
import { answerSegments } from "@/components/ask/answer";
import { readEvents } from "@/components/ask/events";

function streamOf(chunks: string[]): Response {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const ch of chunks) c.enqueue(enc.encode(ch));
        c.close();
      },
    }),
  );
}

describe("readEvents", () => {
  it("parses events split across network chunks", async () => {
    const res = streamOf([
      'event: intent\ndata: {"type":"intent","intent":"find"}\n\nevent: te',
      'xt\ndata: {"type":"text","delta":"Hi"}\n\n',
      'event: done\ndata: {"type":"done","source":"template"}\n\n',
    ]);
    const out = [];
    for await (const e of readEvents(res)) out.push(e);
    expect(out).toEqual([
      { type: "intent", intent: "find" },
      { type: "text", delta: "Hi" },
      { type: "done", source: "template" },
    ]);
  });
});

const ROBOT = {
  workId: "kosha:the-wild-robot",
  editionId: "e1",
  title: "The Wild Robot",
  authorLine: "Peter Brown",
  year: 2016,
  callNumber: "813.6 BRO",
  isbn13: null,
  availability: {
    copies: 2,
    available: 2,
    onLoan: 0,
    onHoldShelf: 0,
    holdsWaiting: 0,
  },
} satisfies BookCard;

describe("answerSegments", () => {
  const cards = new Map([[ROBOT.workId, ROBOT]]);
  it("turns tokens into book references from database cards", () => {
    expect(
      answerSegments("Try [[work:kosha:the-wild-robot]] today.", cards),
    ).toEqual([
      { kind: "text", text: "Try " },
      { kind: "book", card: ROBOT },
      { kind: "text", text: " today." },
    ]);
  });
  it("drops tokens with no card and hides a half-arrived token", () => {
    expect(
      answerSegments("See [[work:OL1W]] and [[work:kosha:the", cards),
    ).toEqual([{ kind: "text", text: "See  and " }]);
  });
});
