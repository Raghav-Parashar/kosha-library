import { describe, expect, it } from "vitest";
import { checkWaits, mentionedWaits } from "../src/waits";

describe("mentionedWaits", () => {
  it.each([
    ["a new hold waits about 9–16 days", { low: 9, high: 16 }],
    ["a new hold waits about 9-16 days", { low: 9, high: 16 }],
    ["a new hold waits 9 to 16 days", { low: 9, high: 16 }],
    ["between 9 and 16 days", { low: 9, high: 16 }],
    ["a 9–16 day wait", { low: 9, high: 16 }],
    ["about 3 days", { low: 3, high: 3 }],
    ["around 3 days", { low: 3, high: 3 }],
    ["it should come back in 3 days", { low: 3, high: 3 }],
    ["the wait is 3 days", { low: 3, high: 3 }],
    ["a wait of 3 days", { low: 3, high: 3 }],
    ["waiting 3 days", { low: 3, high: 3 }],
  ])("reads %j as a wait", (text, wait) => {
    expect(mentionedWaits(text)).toEqual([wait]);
  });

  it.each([
    "Loans run for a 14 days loan period.",
    "You can keep it 14 days.",
    "It is due 10 Dec.",
    "3 waiting · 2 copies",
    "Clean Code is due in 3 days.",
    "You can collect it within 7 days.",
    "The loan period is about 14 days.",
  ])("reads no wait in %j", (text) => {
    expect(mentionedWaits(text)).toEqual([]);
  });
});

describe("day phrases beside wait wording", () => {
  it("faults an invented spaced range, and waits hidden behind due/loan/collect", () => {
    expect(checkWaits("A new hold waits 9 - 16 days.", [])).toBe("fault");
    for (const said of [
      "The wait is due to end in about 3 days.",
      "It's on loan and should be back in about 3 days.",
      "You'd collect it in about 3 days.",
    ])
      expect(checkWaits(said, [])).toBe("fault");
  });

  it("still reads a wait in a clause with wait wording", () => {
    expect(mentionedWaits("A new hold would wait about 3 days.")).toEqual([
      { low: 3, high: 3 },
    ]);
    expect(checkWaits("A new hold would wait about 3 days.", [])).toBe("fault");
    expect(checkWaits("You would be in the queue in about 3 days.", [])).toBe(
      "fault",
    );
  });
});

describe("checkWaits", () => {
  const demo = [{ low: 9, high: 16, isDemo: true }];
  const real = [{ low: 9, high: 16, isDemo: false }];

  it("accepts a labelled demo wait, and a real wait", () => {
    expect(checkWaits("about 9–16 days (demo estimate)", demo)).toBe("ok");
    expect(checkWaits("about 9–16 days", real)).toBe("ok");
  });

  it("asks for the demo note on an unlabelled demo wait", () => {
    expect(checkWaits("about 9–16 days", demo)).toBe("needs-demo-note");
  });

  it("faults a range no tool returned, and any wait when none was returned", () => {
    expect(checkWaits("about 9–17 days", demo)).toBe("fault");
    expect(checkWaits("about 3 days", [])).toBe("fault");
  });

  it("accepts an answer with no wait at all", () => {
    expect(checkWaits("It is on the shelf.", [])).toBe("ok");
  });
});
