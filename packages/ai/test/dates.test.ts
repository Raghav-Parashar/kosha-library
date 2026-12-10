import { describe, expect, it } from "vitest";
import { dateAllowed, dateKey, mentionedDates } from "../src/dates";

const dayMonth = (text: string) =>
  mentionedDates(text).map((d) => `${d.month}-${d.day}`);

describe("mentionedDates", () => {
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
    expect(dayMonth(text)).toEqual([day]);
  });

  it("finds every date in an answer", () => {
    expect(
      dayMonth("Godaan is due 10 Dec and Clean Code on December 13."),
    ).toEqual(["12-10", "12-13"]);
  });

  it.each([
    ["due 13 December 2027", 2027],
    ["due 13 Dec, 2027", 2027],
    ["due December 13th, 2027", 2027],
    ["due Dec 13 2027", 2027],
    ["due 2027-12-13", 2027],
    ["due 13 Dec", null],
    ["due Dec 13", null],
  ])("reads the year in %j", (text, year) => {
    expect(mentionedDates(text)).toEqual([{ year, month: 12, day: 13 }]);
  });

  it.each([
    "about 9–16 days",
    "about 9-16 days",
    "3 waiting · 2 copies",
    "You may 2 books out.",
    "Call number 823.92 ISH",
    "Room 10, Dec Hall",
  ])("reads no date in %j", (text) => {
    expect(mentionedDates(text)).toEqual([]);
  });
});

describe("dateKey", () => {
  it("writes a full date, or a day and month when no year was given", () => {
    expect(dateKey({ year: 2026, month: 12, day: 5 })).toBe("2026-12-05");
    expect(dateKey({ year: null, month: 1, day: 5 })).toBe("--01-05");
  });
});

describe("dateAllowed", () => {
  const tools = new Set(["2026-12-13"]);
  it("needs the year to match when the answer writes one", () => {
    expect(dateAllowed({ year: 2026, month: 12, day: 13 }, tools)).toBe(true);
    expect(dateAllowed({ year: 2027, month: 12, day: 13 }, tools)).toBe(false);
  });

  it("needs only the day and month when the answer writes no year", () => {
    expect(dateAllowed({ year: null, month: 12, day: 13 }, tools)).toBe(true);
    expect(dateAllowed({ year: null, month: 12, day: 14 }, tools)).toBe(false);
  });

  it("lets a day the member wrote without a year be echoed in any form", () => {
    const echoed = new Set(["--12-15"]);
    expect(dateAllowed({ year: null, month: 12, day: 15 }, echoed)).toBe(true);
    expect(dateAllowed({ year: 2026, month: 12, day: 15 }, echoed)).toBe(true);
    expect(dateAllowed({ year: null, month: 11, day: 15 }, echoed)).toBe(false);
  });
});
