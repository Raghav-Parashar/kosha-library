import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadPickup } from "@/server/pickup";
import { apiHarness, demoNow } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("the pickup shelf", () => {
  it("shows ready holds; Mark collected lends the copy to the holder, once", async () => {
    const ravi = await h.actorFor("ravi");
    const p = await loadPickup(h.db, ravi, demoNow());
    const wild = p.ready.find((r) => r.title === "The Wild Robot");
    expect(wild?.memberName).toBe("Aisha S.");
    expect(wild?.readyUntil).toMatch(/T/);

    const { cookie } = await h.signIn("ravi");
    const req = {
      cookie,
      headers: { "idempotency-key": `collect-${wild?.holdId}` },
      body: { copyId: wild?.copyId, memberId: wild?.memberId },
    };
    const lent = await h.call("POST", "/loans", req);
    expect(lent.status).toBe(201);
    const again = await h.call("POST", "/loans", req);
    expect(again.json.id).toBe(lent.json.id);

    const after = await loadPickup(h.db, ravi, demoNow());
    expect(after.ready.some((r) => r.holdId === wild?.holdId)).toBe(false);
  });

  it("is refused to members", async () => {
    await expect(
      loadPickup(h.db, await h.actorFor("aisha"), demoNow()),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});
