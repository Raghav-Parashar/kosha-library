import { describe, expect, it } from "vitest";
import type { Calendar } from "../src/dates";
import {
  type CheckoutFacts,
  checkoutBlocker,
  computeFine,
  holdBlocker,
  medianDays,
  predictWait,
  renewalBlocker,
} from "../src/rules";

const IST = "Asia/Kolkata";
const winterBreak: Calendar = {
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
// ₹2 a day, 1 day's grace, capped at ₹100.
const student = {
  memberType: "student",
  finePerDayPaise: 200,
  graceDays: 1,
  fineCapPaise: 10_000,
} as const;

describe("computeFine", () => {
  it.each([
    // [calendar, due, returned, paise, late open days, chargeable]
    [open, "2026-12-10", "2026-12-09", 0, 0, 0], // early
    [open, "2026-12-10", "2026-12-10", 0, 0, 0], // on the due date
    [open, "2026-12-10", "2026-12-11", 0, 1, 0], // inside grace
    [open, "2026-12-10", "2026-12-12", 200, 2, 1],
    [open, "2026-12-10", "2026-12-20", 1_800, 10, 9],
    [open, "2026-12-10", "2027-03-10", 10_000, 90, 89], // capped
    [winterBreak, "2026-12-23", "2027-01-02", 200, 2, 1], // the break is not charged
    [winterBreak, "2026-12-24", "2026-12-31", 0, 0, 0],
  ] as const)(
    "%#: due %s, back %s → %i paise",
    (cal, due, back, paise, late, chargeable) => {
      const f = computeFine(cal, student, due, back);
      expect(f.amountPaise).toBe(paise);
      expect(f.rule.lateOpenDays).toBe(late);
      expect(f.rule.chargeableDays).toBe(chargeable);
    },
  );

  it("snapshots the rule it used", () => {
    const f = computeFine(winterBreak, student, "2026-12-23", "2027-01-03");
    expect(f.rule).toMatchObject({
      version: 1,
      memberType: "student",
      finePerDayPaise: 200,
      graceDays: 1,
      fineCapPaise: 10_000,
      timeZone: IST,
      dueDate: "2026-12-23",
      returnDate: "2027-01-03",
      capped: false,
    });
    expect(f.rule.closedDaysSkipped).toHaveLength(8);
  });

  it("marks capped fines", () => {
    expect(
      computeFine(open, student, "2026-01-01", "2026-12-01").rule.capped,
    ).toBe(true);
  });
});

describe("checkoutBlocker", () => {
  const base: CheckoutFacts = {
    policy: { maxLoans: 4, maxOpenFinesPaise: 5_000 },
    copyStatus: "available",
    activeLoans: 0,
    openFinesPaise: 0,
    readyHoldMemberId: null,
    borrowerId: "aisha",
  };
  it.each([
    [{}, null],
    [{ activeLoans: 3 }, null],
    [{ activeLoans: 4 }, "loan_limit_reached"],
    [{ openFinesPaise: 5_000 }, null],
    [{ openFinesPaise: 5_001 }, "fines_over_threshold"],
    [{ copyStatus: "on_loan" }, "copy_unavailable"],
    [{ copyStatus: "lost" }, "copy_unavailable"],
    [{ copyStatus: "withdrawn" }, "copy_unavailable"],
    [
      { copyStatus: "on_hold_shelf", readyHoldMemberId: "ravi" },
      "held_for_another_member",
    ],
    [
      { copyStatus: "on_hold_shelf", readyHoldMemberId: null },
      "held_for_another_member",
    ],
    [{ copyStatus: "on_hold_shelf", readyHoldMemberId: "aisha" }, null],
    [
      {
        copyStatus: "on_hold_shelf",
        readyHoldMemberId: "aisha",
        activeLoans: 4,
      },
      "loan_limit_reached",
    ],
  ] as const)("%# %o → %s", (facts, expected) => {
    expect(checkoutBlocker({ ...base, ...facts })).toBe(expected);
  });
});

describe("renewalBlocker", () => {
  it.each([
    [{ renewals: 0, overdue: false, waitingHolds: 0 }, null],
    [{ renewals: 1, overdue: false, waitingHolds: 0 }, null],
    [{ renewals: 2, overdue: false, waitingHolds: 0 }, "renewal_limit_reached"],
    [{ renewals: 0, overdue: false, waitingHolds: 1 }, "holds_waiting"],
    [{ renewals: 0, overdue: true, waitingHolds: 0 }, "loan_overdue"],
  ])("%# %o → %s", (facts, expected) => {
    expect(renewalBlocker({ policy: { maxRenewals: 2 }, ...facts })).toBe(
      expected,
    );
  });
});

describe("holdBlocker", () => {
  it.each([
    [
      {
        openHolds: 0,
        hasOpenHoldOnEdition: false,
        hasActiveLoanOfEdition: false,
      },
      null,
    ],
    [
      {
        openHolds: 5,
        hasOpenHoldOnEdition: false,
        hasActiveLoanOfEdition: false,
      },
      "hold_limit_reached",
    ],
    [
      {
        openHolds: 1,
        hasOpenHoldOnEdition: true,
        hasActiveLoanOfEdition: false,
      },
      "hold_exists",
    ],
    [
      {
        openHolds: 0,
        hasOpenHoldOnEdition: false,
        hasActiveLoanOfEdition: true,
      },
      "already_on_loan",
    ],
  ])("%# %o → %s", (facts, expected) => {
    expect(holdBlocker({ policy: { maxHolds: 5 }, ...facts })).toBe(expected);
  });
});

describe("predictWait", () => {
  it.each([
    // [position, copies, days left on loans, median, expected days]
    [1, 1, [5], 14, 5],
    [2, 1, [5], 14, 19],
    [1, 2, [9, 3], 14, 3], // the copy due back soonest serves first
    [2, 2, [9, 3], 14, 9],
    [3, 2, [9, 3], 14, 17],
    [14, 2, [1, 4], 14, 88], // Atomic Habits: 14 holds on 2 copies
    [1, 2, [], 14, 14], // no loan data: assume a median loan
    [1, 1, [-3], 14, 1], // overdue loans count as due tomorrow
  ])(
    "position %i on %i copies %o (median %i) → %i days",
    (position, copies, left, median, days) => {
      const w = predictWait({
        position,
        copies,
        daysLeftOnLoans: left,
        medianLoanDays: median,
      });
      expect(w?.kind).toBe("estimate");
      expect(w?.days).toBe(days);
      expect(w?.lowDays).toBeLessThanOrEqual(days);
      expect(w?.highDays).toBeGreaterThanOrEqual(days);
    },
  );

  it("follows the queue order: 2 copies due in 1 and 22 days, median 14", () => {
    const days = [1, 2, 3, 4, 5].map(
      (position) =>
        predictWait({
          position,
          copies: 2,
          daysLeftOnLoans: [1, 22],
          medianLoanDays: 14,
        })?.days,
    );
    expect(days).toEqual([1, 15, 22, 29, 36]);
  });

  it("never gives a later place a shorter wait than an earlier one", () => {
    let seed = 20261211;
    const rand = (n: number) => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return Math.floor((seed / 4294967296) * n);
    };
    for (let i = 0; i < 300; i++) {
      const copies = 1 + rand(5);
      const loans = rand(copies + 1);
      const left = Array.from({ length: loans }, () => rand(60) - 5);
      const median = 1 + rand(30);
      let prev = 0;
      for (let position = 1; position <= 25; position++) {
        const w = predictWait({
          position,
          copies,
          daysLeftOnLoans: left,
          medianLoanDays: median,
        });
        expect(w?.days).toBeGreaterThanOrEqual(prev);
        prev = w?.days ?? prev;
      }
    }
  });

  it("matches a place-by-place simulation, and a long queue stays cheap", () => {
    const simulate = (
      position: number,
      left: number[],
      copies: number,
      m: number,
    ) => {
      const free = left
        .map((d) => Math.max(1, Math.ceil(d)))
        .sort((a, b) => a - b);
      while (free.length < copies) free.push(m);
      free.length = copies;
      let days = 0;
      for (let p = 1; p <= position; p++) {
        const i = free.indexOf(Math.min(...free));
        days = free[i] as number;
        free[i] = days + m;
      }
      return days;
    };
    for (const [copies, left, m] of [
      [1, [3], 14],
      [3, [1, 1, 40], 7],
      [4, [-2, 9], 21],
      [2, [], 10],
    ] as const) {
      for (let position = 1; position <= 30; position++) {
        expect(
          predictWait({
            position,
            copies,
            daysLeftOnLoans: [...left],
            medianLoanDays: m,
          })?.days,
        ).toBe(simulate(position, [...left], copies, m));
      }
    }
    const t = performance.now();
    const far = predictWait({
      position: 5_000_000,
      copies: 50,
      daysLeftOnLoans: [1, 400],
      medianLoanDays: 1,
    });
    expect(performance.now() - t).toBeLessThan(50);
    expect(far?.days).toBeGreaterThan(0);
  });

  it("has no estimate when nothing circulates", () => {
    expect(
      predictWait({
        position: 1,
        copies: 0,
        daysLeftOnLoans: [],
        medianLoanDays: 14,
      }),
    ).toBeNull();
  });
});

describe("medianDays", () => {
  it.each([
    [[], 14, 14],
    [[10], 14, 10],
    [[3, 10, 20], 14, 10],
    [[3, 10, 12, 20], 14, 11],
    [[0, 0], 14, 1],
  ])("%o (fallback %i) → %i", (lengths, fallback, expected) => {
    expect(medianDays(lengths, fallback)).toBe(expected);
  });
});
