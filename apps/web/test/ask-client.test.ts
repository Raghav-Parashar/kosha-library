import type { BookCard } from "@kosha/ai";
import { describe, expect, it, vi } from "vitest";
import { answerSegments, historyText, withTurn } from "@/components/ask/answer";
import { confirmRequest } from "@/components/ask/confirm";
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

describe("readEvents robustness", () => {
  const collect = async (res: Response) => {
    const out = [];
    for await (const e of readEvents(res)) out.push(e);
    return out;
  };
  it("accepts CRLF line endings", async () => {
    const out = await collect(
      streamOf(['event: text\r\ndata: {"type":"text","delta":"a"}\r\n\r\n']),
    );
    expect(out).toEqual([{ type: "text", delta: "a" }]);
  });
  it("parses a final event with no trailing blank line", async () => {
    const out = await collect(
      streamOf(['data: {"type":"done","source":"template"}']),
    );
    expect(out).toEqual([{ type: "done", source: "template" }]);
  });
  it("skips one malformed block between good ones", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const out = await collect(
        streamOf([
          'data: {"type":"text","delta":"a"}\n\ndata: {oops\n\ndata: {"type":"text","delta":"b"}\n\n',
        ]),
      );
      expect(out).toEqual([
        { type: "text", delta: "a" },
        { type: "text", delta: "b" },
      ]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(warn.mock.calls)).not.toContain("oops");
    } finally {
      warn.mockRestore();
    }
  });
  it("keeps a multi-byte character split across chunks", async () => {
    const bytes = new TextEncoder().encode(
      'data: {"type":"text","delta":"₹ नमस्ते"}\n\n',
    );
    const cut = bytes.indexOf(0xe2) + 1;
    const res = new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(bytes.slice(0, cut));
          c.enqueue(bytes.slice(cut));
          c.close();
        },
      }),
    );
    expect(await collect(res)).toEqual([{ type: "text", delta: "₹ नमस्ते" }]);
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

describe("historyText", () => {
  const cards = new Map([[ROBOT.workId, ROBOT]]);
  it("sends titles, not tokens, so the next turn has no ids to reuse", () => {
    expect(historyText("Try [[work:kosha:the-wild-robot]] today.", cards)).toBe(
      `Try ${ROBOT.title} today.`,
    );
  });
  it("drops a token with no card and closes the gap it leaves", () => {
    expect(
      historyText(
        "Try [[work:kosha:the-wild-robot]] or [[work:OL999W]], soon.",
        cards,
      ),
    ).toBe(`Try ${ROBOT.title} or, soon.`);
    expect(historyText("[[work:OL999W]] is due soon.", cards)).toBe(
      "is due soon.",
    );
  });
});

describe("withTurn", () => {
  const cards = new Map([[ROBOT.workId, ROBOT]]);
  it("adds the member's question and the answer, with titles for tokens", () => {
    expect(
      withTurn([], "robots?", "Try [[work:kosha:the-wild-robot]].", cards),
    ).toEqual([
      { role: "member", text: "robots?" },
      { role: "librarian", text: `Try ${ROBOT.title}.` },
    ]);
  });

  it("adds nothing when the answer is empty once tokens are dropped", () => {
    const before = [{ role: "member" as const, text: "hi" }];
    expect(withTurn(before, "again", "[[work:OL999W]]", cards)).toBe(before);
    expect(withTurn(before, "again", "", cards)).toBe(before);
  });

  it("keeps the last six turns of at most 1,000 characters", () => {
    let h = withTurn([], "q", "a".repeat(1200), cards);
    expect(h[1]?.text).toHaveLength(1000);
    for (let n = 0; n < 4; n++) h = withTurn(h, `q${n}`, `a${n}`, cards);
    expect(h).toHaveLength(6);
    expect(h[0]).toEqual({ role: "member", text: "q1" });
  });
});

describe("confirmRequest", () => {
  it("sends a fresh idempotency key on each click, so a refused confirm can be retried", () => {
    const a = confirmRequest();
    const b = confirmRequest();
    expect(a.method).toBe("POST");
    const key = (r: RequestInit) =>
      (r.headers as Record<string, string>)["idempotency-key"];
    expect(key(a)).toMatch(/^[0-9a-f-]{36}$/);
    expect(key(a)).not.toBe(key(b));
  });
});
