import { describe, expect, it, vi } from "vitest";
import {
  type AnswerCache,
  answerKey,
  MemoryAnswerStore,
} from "../src/answer-cache";
import { CircuitBreaker } from "../src/breaker";
import { type Attempt, runLibrarian } from "../src/librarian";
import { rateLimited, type ScriptStep, scriptedModel } from "../src/testing";
import type { LibrarianEvent, LibrarianTools, Turn } from "../src/types";
import { card, fakeTools } from "./fakes";

const ROBOT_ANSWER: ScriptStep[] = [
  { tools: [{ name: "search_catalog", input: { query: "robot" } }] },
  { text: "Try [[work:kosha:the-wild-robot]], on the shelf now." },
];

function desk(steps: ScriptStep[] = ROBOT_ANSWER) {
  const store = new MemoryAnswerStore();
  let models = 0;
  const ask = async (
    message: string,
    o: {
      scope?: string;
      tools?: LibrarianTools;
      history?: Turn[];
      mayAskModel?: () => Promise<boolean>;
      forceTemplate?: boolean;
    } = {},
  ) => {
    const { model, calls } = scriptedModel(steps);
    const out: LibrarianEvent[] = [];
    const cache: AnswerCache = { store, scope: o.scope ?? "lib:adult" };
    for await (const e of runLibrarian({
      providers: [{ name: "groq", model }],
      breaker: new CircuitBreaker(),
      message,
      ...o,
      tools: o.tools ?? fakeTools().tools,
      cache,
    }))
      out.push(e);
    models += calls.length > 0 ? 1 : 0;
    return { events: out, done: out.at(-1), asked: calls.length > 0 };
  };
  return { ask, store, asked: () => models };
}

describe("recent answers", () => {
  it("answers a repeated question without a model, whatever its case and punctuation", async () => {
    const d = desk();
    const first = await d.ask("Do you have The Wild Robot?");
    expect(first.done).toEqual({ type: "done", source: "groq" });
    const again = await d.ask("do you have  the wild robot");
    expect(again.asked).toBe(false);
    expect(again.done).toEqual({ type: "done", source: "groq", cached: true });
    expect(again.events.map((e) => e.type)).toEqual([
      "intent",
      "cards",
      "text",
      "done",
    ]);
    expect(again.events[1]).toMatchObject({
      items: [{ workId: "kosha:the-wild-robot" }],
    });
  });

  it("asks again once a book it names has changed", async () => {
    const d = desk();
    await d.ask("Do you have The Wild Robot?");
    const gone = fakeTools({
      getWork: async () => ({
        card: card("the-wild-robot", "The Wild Robot", 0),
        subjects: [],
        description: null,
        wait: { lowDays: 9, highDays: 16, isDemo: true },
      }),
    }).tools;
    expect(
      (await d.ask("Do you have The Wild Robot?", { tools: gone })).asked,
    ).toBe(true);
    const hidden = fakeTools({ getWork: async () => null }).tools;
    expect(
      (await d.ask("Do you have The Wild Robot?", { tools: hidden })).asked,
    ).toBe(true);
  });

  it("keeps libraries and age bands apart", async () => {
    const d = desk();
    await d.ask("Do you have The Wild Robot?", { scope: "lib:adult" });
    for (const scope of ["lib:child", "lib:teen", "other:adult"])
      expect(
        (await d.ask("Do you have The Wild Robot?", { scope })).asked,
      ).toBe(true);
    expect(answerKey("a", "find", "x")).not.toBe(answerKey("b", "find", "x"));
  });

  it("never keeps an answer that looked at the member", async () => {
    const d = desk([
      {
        tools: [
          { name: "my_loans", input: {} },
          { name: "search_catalog", input: { query: "robot" } },
        ],
      },
      { text: "Try [[work:kosha:the-wild-robot]]." },
    ]);
    await d.ask("recommend something like the wild robot");
    expect((await d.ask("recommend something like the wild robot")).asked).toBe(
      true,
    );
    const slip = desk([
      {
        tools: [
          { name: "search_catalog", input: { query: "klara" } },
          {
            name: "propose_hold",
            input: { workId: "kosha:klara-and-the-sun" },
          },
        ],
      },
      { text: "[[work:kosha:klara-and-the-sun]] is out." },
    ]);
    await slip.ask("Is Klara and the Sun available?");
    expect((await slip.ask("Is Klara and the Sun available?")).asked).toBe(
      true,
    );
  });

  it("neither keeps nor uses an answer in the middle of a conversation", async () => {
    const d = desk();
    const history: Turn[] = [{ role: "member", text: "Something for a child" }];
    await d.ask("Do you have The Wild Robot?", { history });
    expect((await d.ask("Do you have The Wild Robot?")).asked).toBe(true);
    expect(
      (await d.ask("Do you have The Wild Robot?", { history })).asked,
    ).toBe(true);
  });

  it("doesn't keep an answer whose book moved while it was being written", async () => {
    const d = desk();
    const moved = fakeTools({
      getWork: async () => ({
        card: card("the-wild-robot", "The Wild Robot", 2),
        subjects: [],
        description: null,
        wait: null,
      }),
    }).tools;
    await d.ask("Do you have The Wild Robot?", { tools: moved });
    expect(
      (await d.ask("Do you have The Wild Robot?", { tools: moved })).asked,
    ).toBe(true);
  });

  it("spends no turn on a kept answer, and gives the template when none is left", async () => {
    const d = desk();
    const spend = vi.fn(async () => true);
    await d.ask("Do you have The Wild Robot?", { mayAskModel: spend });
    await d.ask("Do you have The Wild Robot?", { mayAskModel: spend });
    expect(spend).toHaveBeenCalledTimes(1);
    const spent = async () => false;
    expect(
      (await d.ask("Do you have Godaan?", { mayAskModel: spent })).done,
    ).toEqual({ type: "done", source: "template" });
    expect(
      (await d.ask("Do you have The Wild Robot?", { forceTemplate: true }))
        .done,
    ).toEqual({ type: "done", source: "template" });
  });

  it("treats a broken store, or nonsense in it, as nothing kept", async () => {
    const d = desk();
    vi.spyOn(d.store, "get").mockRejectedValueOnce(new Error("down"));
    vi.spyOn(d.store, "set").mockRejectedValueOnce(new Error("down"));
    expect((await d.ask("Do you have The Wild Robot?")).done).toEqual({
      type: "done",
      source: "groq",
    });
    vi.spyOn(d.store, "get").mockResolvedValueOnce({
      source: "groq",
      text: "Try [[work:kosha:godaan]].",
      books: [["kosha:the-wild-robot", "x"]],
    });
    expect((await d.ask("Do you have The Wild Robot?")).asked).toBe(true);
  });
});

describe("MemoryAnswerStore", () => {
  it("forgets after its time, and drops the oldest when full", async () => {
    let now = 0;
    const s = new MemoryAnswerStore(() => now, 2);
    await s.set("a", 1, 100);
    now = 100;
    expect(await s.get("a")).toBeNull();
    for (const k of ["b", "c", "d"]) await s.set(k, k, 100);
    expect([await s.get("b"), await s.get("c"), await s.get("d")]).toEqual([
      null,
      "c",
      "d",
    ]);
  });
});

describe("attempts", () => {
  it("reports each provider's outcome and tokens, and no words", async () => {
    const attempts: Attempt[] = [];
    const bad = scriptedModel([], { throwOnCall: rateLimited() }).model;
    const good = scriptedModel(ROBOT_ANSWER).model;
    for await (const _ of runLibrarian({
      providers: [
        { name: "claude", model: bad },
        { name: "groq", model: good },
      ],
      breaker: new CircuitBreaker(),
      tools: fakeTools().tools,
      message: "Do you have The Wild Robot?",
      onAttempt: (a) => attempts.push(a),
    }));
    expect(attempts).toMatchObject([
      { provider: "claude", outcome: "failed", status: 429 },
      {
        provider: "groq",
        outcome: "answered",
        inputTokens: 2,
        outputTokens: 2,
      },
    ]);
    expect(JSON.stringify(attempts)).not.toMatch(/robot/i);
  });
});
