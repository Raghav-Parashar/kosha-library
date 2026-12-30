// Policies and calendar: the rules as they stand; closing a day changes only future due dates.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays } from "../src/dates";
import { policyBoard, readerRules, setClosedDay } from "../src/policies";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

describe("reader rules", () => {
  it("gives a member their own card's rules and only the closed days ahead", async () => {
    const r = await readerRules(t.db, t.aisha, demoNow());
    const board = await policyBoard(t.db, t.ravi, demoNow());
    expect(r.rules).toEqual(
      board.policies.find((p) => p.memberType === "student"),
    );
    expect(r.closed.length).toBeGreaterThan(0);
    expect(r.closed.every((c) => c.day >= r.today)).toBe(true);
  });
});

describe("policy board", () => {
  it("shows every member type's rules and the closed days", async () => {
    const b = await policyBoard(t.db, t.ravi, demoNow());
    expect(b.policies.map((p) => p.memberType).sort()).toEqual([
      "faculty",
      "staff",
      "student",
    ]);
    expect(b.policies[0]).toMatchObject({
      loanDays: expect.any(Number),
      finePerDayPaise: expect.any(Number),
    });
    expect(JSON.stringify(b.policies)).not.toMatch(/libraryId|"id"/);
    expect(b.closed.length).toBeGreaterThan(0);
  });

  it("closes a future day and opens it again; past days can't change", async () => {
    const b = await policyBoard(t.db, t.ravi, demoNow());
    const day = addDays(b.today, 9);
    const c = await setClosedDay(t.db, t.ravi, {
      day,
      closed: true,
      reason: "Staff training",
      now: demoNow(),
    });
    expect(c).toMatchObject({ day, closed: true, reason: "Staff training" });
    expect((await policyBoard(t.db, t.ravi, demoNow())).closed).toContainEqual({
      day,
      reason: "Staff training",
    });
    await setClosedDay(t.db, t.ravi, { day, closed: false, now: demoNow() });
    expect(
      (await policyBoard(t.db, t.ravi, demoNow())).closed.some(
        (d) => d.day === day,
      ),
    ).toBe(false);
    await expect(
      setClosedDay(t.db, t.ravi, {
        day: addDays(b.today, -1),
        closed: true,
        now: demoNow(),
      }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    await expect(
      setClosedDay(t.db, t.ravi, {
        day: "2026-13-40",
        closed: true,
        now: demoNow(),
      }),
    ).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("is staff only", async () => {
    await expect(policyBoard(t.db, t.aisha)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      setClosedDay(t.db, t.aisha, { day: "2027-01-05", closed: true }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});
