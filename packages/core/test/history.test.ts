// My shelf's reading log: only the member's own, only while they keep history (spec §8).
import { member } from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readingLogFor } from "../src/history";
import { seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;

beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

describe("readingLogFor", () => {
  it("lists Aisha's returned books, newest first, with titles (she opted in)", async () => {
    const r = await readingLogFor(t.db, t.aisha);
    expect(r.optedIn).toBe(true);
    expect(r.items.length).toBeGreaterThan(0);
    for (const e of r.items) {
      expect(e.title).toEqual(expect.any(String));
      expect(e.workId).toMatch(/^kosha:/);
      expect(e.returnedAt.getTime()).toBeGreaterThanOrEqual(
        e.borrowedAt.getTime(),
      );
    }
    const times = r.items.map((e) => e.returnedAt.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("shows nothing while history is off, even if rows exist (Ravi)", async () => {
    const r = await readingLogFor(t.db, t.ravi);
    expect(r).toEqual({ optedIn: false, items: [] });
  });

  it("stops showing the log the moment a member turns history off", async () => {
    await t.db
      .update(member)
      .set({ historyOptIn: false })
      .where(eq(member.id, t.aisha.memberId));
    try {
      expect(await readingLogFor(t.db, t.aisha)).toEqual({
        optedIn: false,
        items: [],
      });
    } finally {
      await t.db
        .update(member)
        .set({ historyOptIn: true })
        .where(eq(member.id, t.aisha.memberId));
    }
  });

  it("names no member and caps the page", async () => {
    const r = await readingLogFor(t.db, t.aisha, { limit: 2 });
    expect(r.items.length).toBeLessThanOrEqual(2);
    expect(JSON.stringify(r)).not.toMatch(/memberId|member_id/);
  });
});
