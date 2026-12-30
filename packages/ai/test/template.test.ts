import { describe, expect, it } from "vitest";
import { routeMessage } from "../src/router";
import { formatDay, templateAnswer } from "../src/template";
import type { HoldRefusal } from "../src/types";
import { FACTS, fakeTools, KLARA, LOANS, ROBOT } from "./fakes";

describe("answers from the library's own records", () => {
  const ask = async (message: string, over = {}) => {
    const { tools, calls } = fakeTools(over);
    const r = await templateAnswer(routeMessage(message), tools);
    // A question about the library is never logged as a book it lacks.
    expect(calls.some((c) => c.startsWith("search:"))).toBe(false);
    return r;
  };

  it("fines: the total and what each is for", async () => {
    expect((await ask("What fines do I owe?")).text).toBe(
      "You owe ₹38.50: ₹36 for Godaan, ₹2.50 for Emma. You can pay at the desk.",
    );
    const none = await ask("do I owe anything", { myFines: async () => [] });
    expect(none.text).toBe("You owe nothing. No fines are open.");
  });

  it("holds: what is ready and the place in each queue", async () => {
    const r = await ask("my holds");
    expect(r.text).toBe(
      "You have 2 holds. [[work:kosha:the-wild-robot]] is ready on shelf H-2, kept until 12 Dec. For [[work:kosha:klara-and-the-sun]] you are number 3 in the queue, about 9–16 days (demo estimate).",
    );
    expect(r.cards).toEqual([ROBOT, KLARA]);
    const [ready, waiting] = await fakeTools().tools.myHolds();
    const turned = await ask("my holds", {
      myHolds: async () => [waiting, ready],
    });
    expect(turned.text).toBe(r.text);
  });

  it.each([
    [
      "Is the library open today?",
      "The library is open today. The next closed day is Friday 25 Dec (Christmas).",
    ],
    [
      "when is the library open tomorrow?",
      "The library is closed tomorrow, Friday 25 Dec (Christmas). It opens again on Monday 28 Dec.",
    ],
    [
      "are you open on sunday",
      "The library is closed on Sunday 27 Dec (Winter break). It opens again on Monday 28 Dec.",
    ],
    [
      "Is the library open on Wednesday?",
      "The library is open on Wednesday 30 Dec. The next closed day is Friday 1 Jan (New Year).",
    ],
    ["library hours", "The library is open today."],
  ])("opening: %s", async (message, said) => {
    const { text } = await ask(message);
    expect(text.startsWith(said)).toBe(true);
    expect(text).toContain("I don’t have its hours");
  });

  it("rules: the reader's own card", async () => {
    expect((await ask("How many books can I borrow?")).text).toBe(
      "With your card you can borrow 4 books at a time, for 14 days. You can renew each one 2 times, if no one is waiting. You can have 5 holds open, and a ready book waits 3 days for you. Late books cost ₹2 a day after 1 day’s grace, up to ₹100 a book.",
    );
    const strict = await ask("borrowing rules", {
      libraryFacts: async () => ({
        ...FACTS,
        rules: { ...FACTS.rules, maxRenewals: 0, finePerDayPaise: 0 },
      }),
    });
    expect(strict.text).toContain("Loans can’t be renewed.");
    expect(strict.text).toContain("There are no late fines.");
  });

  it("author: only for the book named", async () => {
    const { tools } = fakeTools();
    const said = async (m: string) =>
      (await templateAnswer(routeMessage(m), tools)).text;
    expect(await said("Who wrote Godaan?")).toBe(
      "[[work:kosha:godaan]] is by A. Author.",
    );
    const near = fakeTools({ searchCatalog: async () => [ROBOT] });
    expect(
      (await templateAnswer(routeMessage("Who wrote Robo Dog?"), near.tools))
        .text,
    ).not.toContain(" is by ");
  });
});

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
      "Ask me for a book by title, author or subject, about your loans, holds and fines, or when the library is open. I can also fill in a slip to hold or renew a book.",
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
