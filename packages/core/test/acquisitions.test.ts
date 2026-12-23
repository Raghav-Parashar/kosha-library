// Reports and buy-next: a forecast for an order, and loans per library day. Staff only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orderForecast } from "../src/purchases";
import { buyNext, loanActivity } from "../src/reports";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

describe("orderForecast", () => {
  it("more copies shorten the wait at the back of the queue (Atomic Habits)", async () => {
    const [top] = await buyNext(t.db, t.ravi);
    expect(top?.title).toBe("Atomic Habits");
    const f = await orderForecast(t.db, t.ravi, {
      editionId: top?.editionId as string,
      extra: top?.suggestedCopies as number,
      now: demoNow(),
    });
    expect(f.waiting).toBeGreaterThan(0);
    expect(f.extra).toBeGreaterThan(0);
    expect(f.waitAfter?.highDays).toBeLessThan(f.waitNow?.highDays as number);
    expect(f.isDemo).toBe(true);
  });

  it("is staff only", async () => {
    const [top] = await buyNext(t.db, t.ravi);
    await expect(
      orderForecast(t.db, t.aisha, {
        editionId: top?.editionId as string,
        extra: 1,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("loanActivity", () => {
  it("counts loans issued and returned on each of the last 14 days, oldest first", async () => {
    const a = await loanActivity(t.db, t.ravi, { days: 14, now: demoNow() });
    expect(a.days).toHaveLength(14);
    const days = a.days.map((d) => d.day);
    expect([...days].sort()).toEqual(days);
    expect(a.issued).toBe(a.days.reduce((n, d) => n + d.issued, 0));
    expect(a.issued + a.returned).toBeGreaterThan(0);
    await expect(loanActivity(t.db, t.aisha)).rejects.toMatchObject({
      code: "forbidden",
    });
  });
});
