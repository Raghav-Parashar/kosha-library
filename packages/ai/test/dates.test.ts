import { describe, expect, it } from "vitest";
import { dayKey, mentionedDays } from "../src/dates";

describe("dayKey", () => {
  it("keeps the day and month of a local date", () => {
    expect(dayKey("2026-12-10")).toBe("12-10");
    expect(dayKey("2027-01-05")).toBe("1-5");
  });
});

describe("mentionedDays", () => {
  it.each([
    ["due 10 Dec", "12-10"],
    ["due 10 December", "12-10"],
    ["due Dec 10", "12-10"],
    ["due December 10", "12-10"],
    ["due 10th Dec", "12-10"],
    ["due December 10th, 2026", "12-10"],
    ["due 10 Dec 2026", "12-10"],
    ["due 2026-12-10", "12-10"],
    ["due 1st of January", "1-1"],
    ["due Sept 3", "9-3"],
  ])("reads %j", (text, day) => {
    expect(mentionedDays(text)).toEqual([day]);
  });

  it("finds every date in an answer", () => {
    expect(
      mentionedDays("Godaan is due 10 Dec and Clean Code on December 13."),
    ).toEqual(["12-10", "12-13"]);
  });

  it.each([
    "about 9–16 days",
    "about 9-16 days",
    "3 waiting · 2 copies",
    "You may 2 books out.",
    "Call number 823.92 ISH",
    "Room 10, Dec Hall",
  ])("reads no date in %j", (text) => {
    expect(mentionedDays(text)).toEqual([]);
  });
});
