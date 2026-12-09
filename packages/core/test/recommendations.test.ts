// Home's "Because you borrowed …" shelf: explainable, history only with opt-in (spec §8).
import { copy, hold, loan, member, readingLog } from "@kosha/db";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recommendationsFor } from "../src/recommendations";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;

beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

async function aishaHasOrRead(): Promise<Set<string>> {
  const id = t.aisha.memberId;
  const loans = await t.db
    .select({ e: copy.editionId })
    .from(loan)
    .innerJoin(copy, eq(copy.id, loan.copyId))
    .where(and(eq(loan.memberId, id), isNull(loan.returnedAt)));
  const holds = await t.db
    .select({ e: hold.editionId })
    .from(hold)
    .where(
      and(eq(hold.memberId, id), inArray(hold.status, ["waiting", "ready"])),
    );
  const reads = await t.db
    .select({ e: readingLog.editionId })
    .from(readingLog)
    .where(eq(readingLog.memberId, id));
  return new Set([...loans, ...holds, ...reads].map((r) => r.e));
}

describe("recommendationsFor", () => {
  it("explains suggestions from one of Aisha's recent reads (she opted in)", async () => {
    const r = await recommendationsFor(t.db, t.aisha, { now: demoNow() });
    expect(r.kind).toBe("because");
    if (r.kind !== "because") return;
    const recent = await t.db
      .select({ e: readingLog.editionId })
      .from(readingLog)
      .where(eq(readingLog.memberId, t.aisha.memberId));
    expect(recent.map((x) => x.e)).toContain(r.anchor.editionId);
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items.length).toBeLessThanOrEqual(6);
    for (const item of r.items) {
      expect(item.why.sameAuthor || item.why.sharedSubjects.length > 0).toBe(
        true,
      );
      expect(item.availability.copies).toBeGreaterThan(0);
    }
  });

  it("never suggests a book she has on loan, is waiting for, or has read", async () => {
    const r = await recommendationsFor(t.db, t.aisha, {
      now: demoNow(),
      limit: 12,
    });
    const mine = await aishaHasOrRead();
    for (const item of r.items) expect(mine.has(item.id)).toBe(false);
  });

  it("uses no reading history without opt-in: popular books, no anchor", async () => {
    await t.db
      .update(member)
      .set({ historyOptIn: false })
      .where(eq(member.id, t.aisha.memberId));
    try {
      const r = await recommendationsFor(t.db, t.aisha, { now: demoNow() });
      expect(r.kind).toBe("popular");
      expect("anchor" in r).toBe(false);
      const mine = await aishaHasOrRead();
      for (const item of r.items) expect(mine.has(item.id)).toBe(false);
    } finally {
      await t.db
        .update(member)
        .set({ historyOptIn: true })
        .where(eq(member.id, t.aisha.memberId));
    }
  });

  it("gives a member without history the popular shelf", async () => {
    const other = await t.otherMember(3);
    const [m] = await t.db
      .select()
      .from(member)
      .where(eq(member.id, other.memberId));
    const r = await recommendationsFor(t.db, other, { now: demoNow() });
    if (!m?.historyOptIn) expect(r.kind).toBe("popular");
    expect(r.items.length).toBeLessThanOrEqual(6);
  });

  it("clamps the limit", async () => {
    const r = await recommendationsFor(t.db, t.aisha, {
      now: demoNow(),
      limit: 999,
    });
    expect(r.items.length).toBeLessThanOrEqual(12);
  });
});
