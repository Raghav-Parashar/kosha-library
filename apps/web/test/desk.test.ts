import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadDesk } from "@/server/desk";
import { apiHarness, demoNow } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("loadDesk", () => {
  it("Ravi: four KPIs, buy-next ranked by holds per copy, anonymised misses", async () => {
    const d = await loadDesk(
      h.db,
      await h.actorFor("ravi"),
      "Ravi K.",
      demoNow(),
    );
    expect(d.firstName).toBe("Ravi");
    expect(d.isDemo).toBe(true);
    expect(d.kpis.map((k) => k.label)).toEqual([
      "On loan",
      "Overdue",
      "Holds waiting",
      "Pickups ready",
    ]);
    const per = d.buyNext.map((r) => r.holdsPerCopy);
    expect([...per].sort((a, b) => b - a)).toEqual(per);
    expect(d.notFound.length).toBeGreaterThan(0);
    const s = JSON.stringify(d);
    for (const id of await h.allMemberIds()) expect(s).not.toContain(id);
  });

  it("refuses members", async () => {
    await expect(
      loadDesk(h.db, await h.actorFor("aisha"), "Aisha S.", demoNow()),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("POST /purchase-orders", () => {
  it("files a purchase slip for staff, once per key, and marks the row on order", async () => {
    const ravi = await h.actorFor("ravi");
    const [top] = (await loadDesk(h.db, ravi, "Ravi K.", demoNow())).buyNext;
    const { cookie } = await h.signIn("ravi");
    const req = {
      cookie,
      headers: { "idempotency-key": "desk-test-order-1" },
      body: { editionId: top?.editionId, copies: 2 },
    };
    const r = await h.call("POST", "/purchase-orders", req);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({
      status: "ordered",
      copies: 2,
      title: top?.title,
    });
    const again = await h.call("POST", "/purchase-orders", req);
    expect(again.status).toBe(201);
    expect(again.json.id).toBe(r.json.id);
    const after = await loadDesk(h.db, ravi, "Ravi K.", demoNow());
    expect(
      after.buyNext.find((x) => x.editionId === top?.editionId)?.onOrder,
    ).toBe(true);
  });

  it("is refused to members", async () => {
    const ravi = await h.actorFor("ravi");
    const [top] = (await loadDesk(h.db, ravi, "Ravi K.", demoNow())).buyNext;
    const { cookie } = await h.signIn("aisha");
    const r = await h.call("POST", "/purchase-orders", {
      cookie,
      headers: { "idempotency-key": "desk-test-order-2" },
      body: { editionId: top?.editionId, copies: 1 },
    });
    expect(r.status).toBe(403);
  });
});
