import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ruleLines } from "@/components/fines/FinesView";
import { loadFines } from "@/server/fines";
import { apiHarness } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("ruleLines", () => {
  it("explains a fine from its stored rule", () => {
    const lines = ruleLines({
      version: 1,
      memberType: "student",
      finePerDayPaise: 200,
      graceDays: 3,
      fineCapPaise: 30000,
      timeZone: "Asia/Kolkata",
      dueDate: "2026-12-01",
      returnDate: "2026-12-10",
      lateOpenDays: 8,
      chargeableDays: 5,
      closedDaysSkipped: ["2026-12-06"],
      capped: false,
    });
    expect(lines).toEqual([
      "8 open days late (due 1 Dec, back 10 Dec)",
      "rule: ₹2 a day after 3 days’ grace (student)",
      "5 days charged",
      "closed days not counted: 6 Dec",
    ]);
  });
});

describe("the fines room", () => {
  it("lists open fines with who owes them; collect and waive (with a reason) close them", async () => {
    const ravi = await h.actorFor("ravi");
    const d = await loadFines(h.db, ravi);
    expect(d.fines.length).toBeGreaterThanOrEqual(2);
    const [first, second] = d.fines;
    expect(first?.memberName).not.toBe("A member");
    expect(first?.rule.version).toBe(1);

    const { cookie } = await h.signIn("ravi");
    const paid = await h.call("POST", `/fines/${first?.id}/collect`, {
      cookie,
      headers: { "idempotency-key": `collect-${first?.id}` },
    });
    expect(paid.status).toBe(200);
    expect(paid.json.status).toBe("paid");

    const noReason = await h.call("POST", `/fines/${second?.id}/waive`, {
      cookie,
      headers: { "idempotency-key": `waive-${second?.id}-x` },
      body: { reason: " " },
    });
    expect(noReason.status).toBeGreaterThanOrEqual(400);
    const waived = await h.call("POST", `/fines/${second?.id}/waive`, {
      cookie,
      headers: { "idempotency-key": `waive-${second?.id}` },
      body: { reason: "First time, returned in good condition" },
    });
    expect(waived.status).toBe(200);
    expect(waived.json).toMatchObject({
      status: "waived",
      reason: "First time, returned in good condition",
    });

    const after = await loadFines(h.db, ravi);
    expect(
      after.fines.some((f) => f.id === first?.id || f.id === second?.id),
    ).toBe(false);
  });

  it("is refused to members", async () => {
    await expect(
      loadFines(h.db, await h.actorFor("aisha")),
    ).rejects.toMatchObject({
      code: "forbidden",
    });
  });
});
