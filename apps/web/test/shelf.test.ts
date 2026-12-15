import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadShelf } from "@/server/shelf";
import { apiHarness, demoNow } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("loadShelf", () => {
  it("Aisha: her loans by due date, ready hold first, and her reading log", async () => {
    const s = await loadShelf(
      h.db,
      await h.actorFor("aisha"),
      "Aisha S.",
      demoNow(),
    );
    expect(s.firstName).toBe("Aisha");
    expect(s.loans.map((l) => l.title)).toEqual(
      expect.arrayContaining(["Godaan"]),
    );
    const dues = s.loans.map((l) => l.dueDate);
    expect([...dues].sort()).toEqual(dues);
    expect(s.holds[0]?.status).toBe("ready");
    expect(s.holds[0]?.title).toBe("The Wild Robot");
    expect(s.history.optedIn).toBe(true);
    expect(s.history.items.length).toBeGreaterThan(0);
    for (const e of s.history.items)
      expect(e.returned).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("staff see only their own shelf (Ravi keeps no history)", async () => {
    const ravi = await h.actorFor("ravi");
    const s = await loadShelf(h.db, ravi, "Ravi K.", demoNow());
    expect(s.history).toEqual({ optedIn: false, items: [] });
    // Ravi has no loans or holds of his own in the seed; the desk's loans are not his.
    expect(s.loans).toEqual([]);
    expect(s.holds).toEqual([]);
  });

  it("names no other member", async () => {
    const aisha = await h.actorFor("aisha");
    const s = JSON.stringify(
      await loadShelf(h.db, aisha, "Aisha S.", demoNow()),
    );
    for (const id of await h.allMemberIds()) expect(s).not.toContain(id);
    expect(s).not.toMatch(/memberId/);
  });
});
