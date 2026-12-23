// The pickup shelf: staff only; collecting a ready hold is a checkout that fulfils it.
import { hold } from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkout } from "../src/loans";
import { pickupShelf } from "../src/pickup";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

describe("pickupShelf", () => {
  it("lists ready holds with who they're for and their pigeonhole", async () => {
    const s = await pickupShelf(t.db, t.ravi, demoNow());
    const wild = s.ready.find((r) => r.title === "The Wild Robot");
    expect(wild).toMatchObject({
      memberName: "Aisha S.",
      pickupShelf: expect.any(String),
    });
    expect(wild?.copyId).toEqual(expect.any(String));
    expect(s.waiting).toBeGreaterThan(0);
  });

  it("is staff only", async () => {
    await expect(pickupShelf(t.db, t.aisha, demoNow())).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("collecting = lending that copy to that member; the slot leaves the shelf", async () => {
    const s = await pickupShelf(t.db, t.ravi, demoNow());
    const slot = s.ready[0];
    expect(slot).toBeDefined();
    const l = await checkout(t.db, t.ravi, {
      copyId: slot?.copyId as string,
      memberId: slot?.memberId,
      idempotencyKey: "collect-test",
      now: demoNow(),
    });
    expect(l.copy.id).toBe(slot?.copyId);
    const [h] = await t.db
      .select()
      .from(hold)
      .where(eq(hold.id, slot?.holdId as string));
    expect(h?.status).toBe("fulfilled");
    const after = await pickupShelf(t.db, t.ravi, demoNow());
    expect(after.ready.some((r) => r.holdId === slot?.holdId)).toBe(false);
  });
});
