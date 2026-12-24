import { describe, expect, it } from "vitest";
import { routeMessage } from "../src/router";
import { formatDay, templateAnswer } from "../src/template";
import type { HoldRefusal } from "../src/types";
import { fakeTools, KLARA, LOANS, ROBOT } from "./fakes";

describe("templateAnswer", () => {
  it("find: lists what the catalogue holds and what is on the shelf", async () => {
    const { tools } = fakeTools();
    const r = await templateAnswer(
      { intent: "find", query: "the wild robot" },
      tools,
    );
    expect(r.text).toBe(
      "Here’s what the catalogue holds for “the wild robot”: [[work:kosha:the-wild-robot]]. [[work:kosha:the-wild-robot]] is on the shelf now.",
    );
    expect(r.cards).toEqual([ROBOT]);
    expect(r.proposals).toEqual([]);
  });

  it("not found: says so plainly", async () => {
    const { tools } = fakeTools();
    const r = await templateAnswer({ intent: "find", query: "ikigai" }, tools);
    expect(r.text).toBe(
      "Nothing in the catalogue matches “ikigai” yet. Searches like this are shown to the librarians when they decide what to buy.",
    );
    expect(r.cards).toEqual([]);
  });

  it("availability: gives the true count, or the wait as an estimate", async () => {
    const { tools } = fakeTools();
    const r = await templateAnswer(
      { intent: "availability", query: "klara" },
      tools,
    );
    expect(r.text).toBe(
      "All 2 copies of [[work:kosha:klara-and-the-sun]] are out, with 3 waiting. A new hold would wait about 9–16 days (demo estimate). I’ve filled in a hold slip if you want to join the queue.",
    );
    expect(r.proposals).toHaveLength(1);
    expect(r.cards).toEqual([KLARA]);
  });

  it("hold: proposes a slip and never claims it is placed", async () => {
    const { tools, calls } = fakeTools();
    const r = await templateAnswer({ intent: "hold", query: "klara" }, tools);
    expect(calls).toContain("hold:kosha:klara-and-the-sun");
    expect(r.proposals[0]?.kind).toBe("hold");
    expect(r.text).not.toMatch(/placed/i);
    expect(r.text).toContain("Stamp it");
  });

  it("my_loans: lists loans by due date", async () => {
    const { tools } = fakeTools();
    const r = await templateAnswer({ intent: "my_loans", query: "" }, tools);
    expect(r.text).toBe(
      "You have 2 books out. [[work:kosha:godaan]] is due 10 Dec. [[work:kosha:clean-code]] is due 13 Dec.",
    );
    expect(r.cards.map((c) => c.workId)).toEqual([
      "kosha:godaan",
      "kosha:clean-code",
    ]);
  });

  it("renew: picks the named loan and proposes a renewal slip", async () => {
    const { tools, calls } = fakeTools();
    const r = await templateAnswer(
      { intent: "renew", query: "Clean Code" },
      tools,
    );
    expect(calls).toContain("renew:L2");
    expect(r.proposals[0]?.kind).toBe("renew");
  });

  it("renew: an unknown title proposes nothing", async () => {
    const { tools, calls } = fakeTools();
    const r = await templateAnswer({ intent: "renew", query: "Dune" }, tools);
    expect(r.text).toBe(
      "I can’t find “Dune” among your loans. You have [[work:kosha:godaan]] and [[work:kosha:clean-code]].",
    );
    expect(r.proposals).toEqual([]);
    expect(calls.some((c) => c.startsWith("renew:"))).toBe(false);
  });

  it("renew: a generic query renews the soonest-due loan", async () => {
    const { tools, calls } = fakeTools();
    await templateAnswer({ intent: "renew", query: "my books" }, tools);
    expect(calls).toContain("renew:L1");
  });

  it("renew: an overdue loan is sent to the desk", async () => {
    const { tools, calls } = fakeTools({
      async myLoans() {
        return [{ ...LOANS[0], overdue: true } as never];
      },
    });
    const r = await templateAnswer({ intent: "renew", query: "Godaan" }, tools);
    expect(r.text).toBe(
      "[[work:kosha:godaan]] is overdue, so it can’t be renewed here. Please bring it to the desk.",
    );
    expect(r.proposals).toEqual([]);
    expect(calls.some((c) => c.startsWith("renew:"))).toBe(false);
  });

  it("general: explains what it can do", async () => {
    const { tools } = fakeTools();
    const r = await templateAnswer({ intent: "general", query: "" }, tools);
    expect(r.text).toBe(
      "Ask me for a book by title, author or subject, about what you have out, or to hold or renew a book.",
    );
  });

  it("an empty lookup answers like general and never searches", async () => {
    const { tools, calls } = fakeTools();
    const r = await templateAnswer(
      { intent: "availability", query: "" },
      tools,
    );
    expect(calls).toEqual([]);
    expect(r.text).toMatch(/^Ask me for a book/);
  });

  it("formats local dates", () => {
    expect(formatDay("2026-12-10")).toBe("10 Dec");
  });

  it.each([
    [
      "already_held",
      "You already have a hold on [[work:kosha:klara-and-the-sun]].",
    ],
    [
      "already_on_loan",
      "You already have [[work:kosha:klara-and-the-sun]] on loan.",
    ],
  ] as const)(
    "hold: a book the member already has (%s) gets no slip",
    async (refused, said) => {
      const { tools } = fakeTools({
        proposeHold: async (): Promise<HoldRefusal> => ({
          refused,
          title: "Klara and the Sun",
        }),
      });
      const r = await templateAnswer({ intent: "hold", query: "klara" }, tools);
      expect(r.text).toBe(said);
      expect(r.proposals).toEqual([]);
      expect(r.cards).toEqual([KLARA]);
    },
  );

  it("availability: a book the member already holds gets no slip", async () => {
    const { tools } = fakeTools({
      proposeHold: async (): Promise<HoldRefusal> => ({
        refused: "already_held",
        title: "Klara and the Sun",
      }),
    });
    const r = await templateAnswer(
      { intent: "availability", query: "klara" },
      tools,
    );
    expect(r.text).toBe(
      "All 2 copies of [[work:kosha:klara-and-the-sun]] are out, with 3 waiting. You already have a hold on [[work:kosha:klara-and-the-sun]].",
    );
    expect(r.proposals).toEqual([]);
  });

  it.each([
    ["Can you hold it for me?", "hold"],
    ["Is it available?", "availability"],
    ["Reserve that one", "hold"],
    ["Do you have this one?", "find"],
    ["Something like that", "recommend"],
  ])("asks which book for %j and looks nothing up", async (message, intent) => {
    const route = routeMessage(message);
    expect(route.intent).toBe(intent);
    const { tools, calls } = fakeTools();
    const r = await templateAnswer(route, tools);
    expect(r.text).toBe(
      "Which book do you mean? Give me a title, author or subject.",
    );
    expect(calls).toEqual([]);
    expect(r.proposals).toEqual([]);
  });

  it("recommend: offers books like the one named, and says why", async () => {
    const { tools, calls } = fakeTools();
    const r = await templateAnswer(
      { intent: "recommend", query: "The Wild Robot" },
      tools,
    );
    expect(calls).toContain("similar:kosha:the-wild-robot");
    expect(r.text).toBe(
      "If you liked [[work:kosha:the-wild-robot]], try [[work:kosha:klara-and-the-sun]]. [[work:kosha:klara-and-the-sun]] shares its subject: Robots.",
    );
    expect(r.cards.map((c) => c.workId)).toEqual([
      "kosha:klara-and-the-sun",
      "kosha:the-wild-robot",
    ]);
  });

  it("recommend: falls back to the search when nothing is close or no book is named", async () => {
    const { tools, calls } = fakeTools();
    const godaan = await templateAnswer(
      { intent: "recommend", query: "Godaan" },
      tools,
    );
    expect(godaan.text).toMatch(/^Starting from “Godaan”/);
    const topic = fakeTools({ searchCatalog: async () => [ROBOT] });
    await templateAnswer(
      { intent: "recommend", query: "machines" },
      topic.tools,
    );
    expect(topic.calls).toEqual([]);
    expect(calls).toContain("similar:kosha:godaan");
  });
});
