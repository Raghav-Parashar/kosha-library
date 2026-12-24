import {
  closedDay,
  copy,
  fine,
  hold,
  loan,
  member,
  readingLog,
} from "@kosha/db";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localDate, startOfLocalDay } from "../src/dates";
import { CATALOGUE } from "../src/demo/catalogue";
import { DEMO_TIMEZONE, resetDemo, seedDemo } from "../src/demo/seed";
import { listHolds } from "../src/holds";
import { listLoans } from "../src/loans";
import { demoNow, seededDb } from "./helpers";

describe("demo seed", () => {
  let t: Awaited<ReturnType<typeof seededDb>>;
  beforeAll(async () => {
    t = await seededDb();
  });
  afterAll(async () => {
    await t.close();
  });

  it("holds a few hundred editions and copies", () => {
    expect(t.summary.editions).toBe(CATALOGUE.length);
    expect(t.summary.editions).toBeGreaterThanOrEqual(150);
    expect(t.summary.copies).toBeGreaterThanOrEqual(300);
    expect(t.summary.activeLoans).toBeGreaterThan(20);
    expect(t.summary.returnedLoans).toBeGreaterThan(50);
  });

  it("gives Aisha Godaan due 10 Dec and Clean Code due 13 Dec", async () => {
    const page = await listLoans(t.db, t.aisha, { now: demoNow() });
    const due = Object.fromEntries(
      page.items.map((l) => [l.edition.title, l.dueDate]),
    );
    expect(due).toEqual({ Godaan: "2026-12-10", "Clean Code": "2026-12-13" });
    expect(page.items.every((l) => !l.isOverdue)).toBe(true);
  });

  it("has The Wild Robot ready for Aisha on H-2 until 12 Dec", async () => {
    const page = await listHolds(t.db, t.aisha, { now: demoNow() });
    expect(page.items).toHaveLength(1);
    const robot = page.items[0];
    expect(robot?.edition.title).toBe("The Wild Robot");
    expect(robot?.status).toBe("ready");
    expect(robot?.pickupShelf).toBe("H-2");
    expect(
      robot?.readyUntil && localDate(robot.readyUntil, DEMO_TIMEZONE),
    ).toBe("2026-12-12");
    const [c] = await t.copiesOf("the-wild-robot");
    expect(c?.status).toBe("on_hold_shelf");
  });

  it("queues 3 for Klara and the Sun and 14 for Atomic Habits on 2 copies", async () => {
    const waiting = async (slug: string) =>
      (
        await t.db
          .select({ n: count() })
          .from(hold)
          .where(
            and(
              eq(hold.editionId, t.editionId(slug)),
              eq(hold.status, "waiting"),
            ),
          )
      )[0]?.n;
    expect(await waiting("klara-and-the-sun")).toBe(3);
    expect(await waiting("atomic-habits")).toBe(14);
    const habits = await t.copiesOf("atomic-habits");
    expect(habits).toHaveLength(2);
    expect(habits.every((c) => c.status === "on_loan")).toBe(true);
  });

  it("keeps copy status consistent with loans and holds", async () => {
    const copies = await t.db.select().from(copy);
    const active = await t.db
      .select()
      .from(loan)
      .where(isNull(loan.returnedAt));
    const ready = await t.db
      .select()
      .from(hold)
      .where(eq(hold.status, "ready"));
    const onLoan = new Set(active.map((l) => l.copyId));
    const onShelf = new Set(ready.map((h) => h.copyId));
    for (const c of copies) {
      expect(c.status === "on_loan").toBe(onLoan.has(c.id));
      expect(c.status === "on_hold_shelf").toBe(onShelf.has(c.id));
    }
    expect(onLoan.size).toBe(active.length);
  });

  it("never overlaps two loans on one copy", async () => {
    const all = await t.db
      .select()
      .from(loan)
      .orderBy(loan.copyId, loan.issuedAt);
    for (let i = 1; i < all.length; i++) {
      const a = all[i - 1];
      const b = all[i];
      if (a && b && a.copyId === b.copyId)
        expect(a.returnedAt && a.returnedAt <= b.issuedAt).toBeTruthy();
    }
  });

  it("unlinks loans returned more than 30 days ago and keeps opted-in history", async () => {
    const linkedOld = await t.db
      .select({ n: count() })
      .from(loan)
      .where(and(eq(loan.libraryId, t.summary.libraryId)));
    expect(linkedOld[0]?.n).toBeGreaterThan(0);
    const old = await t.db
      .select()
      .from(loan)
      .where(eq(loan.libraryId, t.summary.libraryId));
    const cutoff = demoNow(-31).getTime();
    for (const l of old)
      if (l.returnedAt && l.returnedAt.getTime() < cutoff)
        expect(l.memberId).toBeNull();
    const history = await t.db
      .select()
      .from(readingLog)
      .where(eq(readingLog.memberId, t.aisha.memberId));
    expect(history.length).toBe(5);
  });

  it("charges fines that match their rule snapshot", async () => {
    const all = await t.db.select().from(fine);
    expect(all.length).toBeGreaterThan(3);
    expect(all.some((f) => f.status === "open")).toBe(true);
    expect(
      all
        .filter((f) => f.status === "waived")
        .every((f) => (f.reason ?? "").length > 3),
    ).toBe(true);
    for (const f of all) {
      const rule = f.rule as {
        chargeableDays: number;
        finePerDayPaise: number;
        fineCapPaise: number;
      };
      expect(f.amountPaise).toBe(
        Math.min(rule.chargeableDays * rule.finePerDayPaise, rule.fineCapPaise),
      );
    }
  });

  it("has every member joining before their first loan, in their card's year", async () => {
    const members = await t.db.select().from(member);
    for (const m of members)
      if (m.cardNumber.startsWith("CL-S-24"))
        expect(localDate(m.createdAt, DEMO_TIMEZONE)).toMatch(/^2024-/);
    const joined = new Map(members.map((m) => [m.id, m.createdAt]));
    for (const l of await t.db.select().from(loan)) {
      // Loans of members who keep no history name nobody.
      if (l.memberId === null) continue;
      expect((joined.get(l.memberId) as Date) < l.issuedAt).toBe(true);
    }
  });

  it("is deterministic and can be reset", async () => {
    const before = await t.db
      .select({ id: loan.id })
      .from(loan)
      .orderBy(loan.id);
    await t.db.update(copy).set({ status: "lost" });
    const again = await resetDemo(t.db);
    expect(again).toEqual(t.summary);
    const after = await t.db
      .select({ id: loan.id })
      .from(loan)
      .orderBy(loan.id);
    expect(after).toEqual(before);
    const lost = await t.db
      .select({ n: count() })
      .from(copy)
      .where(eq(copy.status, "lost"));
    expect(lost[0]?.n).toBe(0);
    // Persona members keep their ids, so existing sessions still resolve.
    const personas = await t.db
      .select({ id: member.id })
      .from(member)
      .where(inArray(member.id, [t.aisha.memberId, t.ravi.memberId]));
    expect(personas).toHaveLength(2);
  });

  // The hosted demo can be reset to today's date, whatever today is.
  it.each(["2026-12-24", "2026-12-28", "2027-01-02", "2027-08-14"])(
    "tells the same story on %s, with holidays on their real dates",
    async (anchor) => {
      await resetDemo(t.db, { anchor });
      const now = new Date(
        startOfLocalDay(anchor, DEMO_TIMEZONE).getTime() + 10 * 3_600_000,
      );
      const closed = new Map(
        (await t.db.select().from(closedDay)).map((c) => [c.day, c.reason]),
      );
      expect(closed.get(`${anchor.slice(0, 4)}-12-25`)).toBe("Christmas");
      expect(closed.get("2027-01-26")).toBe("Republic Day");

      const loans = await listLoans(t.db, t.aisha, { now });
      expect(loans.items.map((l) => l.edition.title).sort()).toEqual([
        "Clean Code",
        "Godaan",
      ]);
      for (const l of loans.items) {
        expect(l.isOverdue).toBe(false);
        expect(closed.has(l.dueDate)).toBe(false);
      }
      const holds = await listHolds(t.db, t.aisha, { now });
      expect(holds.items[0]?.status).toBe("ready");
      expect((holds.items[0]?.readyUntil as Date) > now).toBe(true);
    },
  );

  it("refuses to seed twice", async () => {
    await expect(seedDemo(t.db)).rejects.toThrow(/already exists/);
  });
});
