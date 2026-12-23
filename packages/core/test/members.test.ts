// The members register: staff only; a ledger never carries reading history.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberLedger, memberRegister } from "../src/members";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

describe("members register", () => {
  it("lists every member by name with counts", async () => {
    const cards = await memberRegister(t.db, t.ravi, demoNow());
    expect(cards.length).toBeGreaterThan(10);
    const names = cards.map((c) => c.displayName);
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);
    const aisha = cards.find((c) => c.id === t.aisha.memberId);
    expect(aisha?.activeLoans).toBeGreaterThan(0);
  });

  it("a ledger shows loans, holds and fines, and only whether history is kept", async () => {
    const l = await memberLedger(t.db, t.ravi, t.aisha.memberId, demoNow());
    expect(l.displayName).toBe("Aisha S.");
    expect(l.keepsHistory).toBe(true);
    expect(l.loans.length).toBeGreaterThan(0);
    expect(l.holds.length).toBeGreaterThan(0);
    expect(JSON.stringify(l)).not.toMatch(/readingLog|borrowedAt|returnedAt/);
  });

  it("is staff only", async () => {
    await expect(memberRegister(t.db, t.aisha)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      memberLedger(t.db, t.aisha, t.ravi.memberId),
    ).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(memberLedger(t.db, t.ravi, "nope")).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
