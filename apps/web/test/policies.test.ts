import { addDays, policyBoard } from "@kosha/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiHarness, demoNow } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("PUT /calendar/{day}", () => {
  it("staff close a future day and open it again; past days are refused", async () => {
    const b = await policyBoard(h.db, await h.actorFor("ravi"), demoNow());
    const day = addDays(b.today, 12);
    const { cookie } = await h.signIn("ravi");
    const closed = await h.call("PUT", `/calendar/${day}`, {
      cookie,
      body: { closed: true, reason: "Staff training" },
    });
    expect(closed.status).toBe(200);
    expect(closed.json).toMatchObject({
      day,
      closed: true,
      reason: "Staff training",
    });
    const open = await h.call("PUT", `/calendar/${day}`, {
      cookie,
      body: { closed: false },
    });
    expect(open.json).toMatchObject({ closed: false, reason: null });
    const past = await h.call("PUT", `/calendar/${addDays(b.today, -2)}`, {
      cookie,
      body: { closed: true },
    });
    expect(past.status).toBeGreaterThanOrEqual(400);
  });

  it("is refused to members", async () => {
    const { cookie } = await h.signIn("aisha");
    const r = await h.call("PUT", "/calendar/2027-02-01", {
      cookie,
      body: { closed: true },
    });
    expect(r.status).toBe(403);
  });
});
