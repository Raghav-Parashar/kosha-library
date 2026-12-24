import { describe, expect, it } from "vitest";
import {
  addDays,
  type Calendar,
  daysBetween,
  dueDateFor,
  endOfLocalDay,
  isLocalDate,
  localDate,
  nextOpenDay,
  openDaysLate,
  startOfLocalDay,
} from "../src/dates";

const IST = "Asia/Kolkata";
// December 2026 demo calendar: Christmas and the winter break.
const december: Calendar = {
  timeZone: IST,
  closed: new Set([
    "2026-12-25",
    "2026-12-26",
    "2026-12-27",
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
  ]),
};
const open: Calendar = { timeZone: IST, closed: new Set() };

describe("localDate", () => {
  it.each([
    ["2026-12-09T18:29:59.999Z", IST, "2026-12-09"],
    ["2026-12-09T18:30:00.000Z", IST, "2026-12-10"], // midnight IST
    ["2026-12-31T20:00:00.000Z", IST, "2027-01-01"],
    ["2026-12-09T03:00:00.000Z", "America/New_York", "2026-12-08"],
    ["2026-12-09T00:00:00.000Z", "UTC", "2026-12-09"],
  ])("%s in %s is %s", (iso, tz, expected) => {
    expect(localDate(new Date(iso), tz)).toBe(expected);
  });
});

describe("day arithmetic", () => {
  it.each([
    ["2026-12-09", 1, "2026-12-10"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2026-03-01", -1, "2026-02-28"],
    ["2028-03-01", -1, "2028-02-29"],
    ["2026-11-26", 14, "2026-12-10"],
  ])("addDays(%s, %i) = %s", (d, n, expected) => {
    expect(addDays(d, n)).toBe(expected);
  });

  it.each([
    ["2026-12-09", "2026-12-23", 14],
    ["2026-12-23", "2026-12-09", -14],
    ["2026-12-31", "2027-01-01", 1],
  ])("daysBetween(%s, %s) = %i", (a, b, expected) => {
    expect(daysBetween(a, b)).toBe(expected);
  });

  it.each([
    ["2026-12-09", true],
    ["2026-02-29", false],
    ["2028-02-29", true],
    ["2026-13-01", false],
    ["9 Dec", false],
  ])("isLocalDate(%s) = %s", (d, ok) => {
    expect(isLocalDate(d)).toBe(ok);
  });
});

describe("day boundaries", () => {
  it.each([
    ["2026-12-10", IST, "2026-12-10T18:29:59.999Z"],
    ["2026-12-10", "UTC", "2026-12-10T23:59:59.999Z"],
    ["2026-07-01", "Europe/London", "2026-07-01T22:59:59.999Z"],
  ])("end of %s in %s is %s", (d, tz, iso) => {
    expect(endOfLocalDay(d, tz).toISOString()).toBe(iso);
  });

  it("starts a day at local midnight", () => {
    expect(startOfLocalDay("2026-12-10", IST).toISOString()).toBe(
      "2026-12-09T18:30:00.000Z",
    );
  });

  it("round-trips the due date", () => {
    expect(localDate(endOfLocalDay("2026-12-13", IST), IST)).toBe("2026-12-13");
  });
});

describe("due dates skip closed days", () => {
  it.each([
    // [issued, loan days, due]
    ["2026-11-26", 14, "2026-12-10"], // Aisha's Godaan
    ["2026-11-29", 14, "2026-12-13"], // Aisha's Clean Code
    ["2026-12-09", 14, "2026-12-23"],
    ["2026-12-11", 14, "2027-01-02"], // lands on 25 Dec → after the winter break
    ["2026-12-17", 14, "2027-01-02"], // lands on 31 Dec
    ["2026-12-20", 5, "2027-01-02"],
    ["2026-12-20", 4, "2026-12-24"],
    ["2026-12-25", 0, "2027-01-02"],
  ])("issued %s for %i days → due %s", (issued, days, due) => {
    expect(dueDateFor(december, issued, days)).toBe(due);
  });

  it("refuses negative loan lengths", () => {
    expect(() => dueDateFor(december, "2026-12-09", -1)).toThrow(RangeError);
  });

  it("gives up rather than loop forever when every day is closed", () => {
    const shut: Calendar = {
      timeZone: IST,
      closed: new Set(
        Array.from({ length: 400 }, (_, i) => addDays("2026-12-01", i)),
      ),
    };
    expect(() => nextOpenDay(shut, "2026-12-01")).toThrow(RangeError);
  });
});

describe("open days late", () => {
  it.each([
    // [calendar, due, returned, late]
    [open, "2026-12-10", "2026-12-10", 0],
    [open, "2026-12-10", "2026-12-09", 0],
    [open, "2026-12-10", "2026-12-11", 1],
    [open, "2026-12-10", "2026-12-20", 10],
    [december, "2026-12-23", "2026-12-24", 1],
    [december, "2026-12-23", "2027-01-02", 2], // 24 Dec and 2 Jan; the break doesn't count
    [december, "2026-12-24", "2026-12-31", 0],
  ] as const)(
    "%#: due %s, returned %s → %i late",
    (cal, due, returned, late) => {
      expect(openDaysLate(cal, due, returned)).toBe(late);
    },
  );
});
