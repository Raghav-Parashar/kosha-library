import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadReports } from "@/server/reports";
import { apiHarness, demoNow } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("loadReports", () => {
  it("stacks by holds per copy, a forecast for the top title, 14 days of loans", async () => {
    const r = await loadReports(h.db, await h.actorFor("ravi"), demoNow());
    const per = r.buy.map((b) => b.holdsPerCopy);
    expect([...per].sort((a, b) => b - a)).toEqual(per);
    expect(r.forecast?.title).toBe("Atomic Habits");
    expect(r.forecast?.waitAfter?.highDays).toBeLessThan(
      r.forecast?.waitNow?.highDays as number,
    );
    expect(r.activity.days).toHaveLength(14);
    expect(r.misses.length).toBeGreaterThan(0);
  });

  it("is refused to members", async () => {
    await expect(
      loadReports(h.db, await h.actorFor("aisha"), demoNow()),
    ).rejects.toMatchObject({
      code: "forbidden",
    });
  });
});
