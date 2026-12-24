import {
  auditLog,
  copy,
  fine,
  hold,
  loan,
  notification,
  readingLog,
} from "@kosha/db";
import { and, desc, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { localDate } from "../src/dates";
import { DEMO_TIMEZONE } from "../src/demo/seed";
import type { DomainErrorCode } from "../src/errors";
import { collectFine, listFines, waiveFine } from "../src/fines";
import {
  cancelHold,
  expireReadyHolds,
  getHold,
  listHolds,
  placeHold,
} from "../src/holds";
import {
  checkout,
  getLoan,
  listLoans,
  renewLoan,
  returnLoan,
} from "../src/loans";
import type { FineRule } from "../src/rules";
import { demoNow, seededDb } from "./helpers";

type T = Awaited<ReturnType<typeof seededDb>>;
let t: T;
let fresh = true;
beforeAll(async () => {
  t = await seededDb();
});
// Each test starts from the seeded demo state.
beforeEach(async () => {
  if (!fresh) await t.reset();
  fresh = false;
});
afterAll(async () => {
  await t.close();
});

async function refused(p: Promise<unknown>, code: DomainErrorCode) {
  await expect(p).rejects.toMatchObject({ name: "DomainError", code });
}
const key = (() => {
  let n = 0;
  return () => `test-key-${++n}`;
})();
async function freeCopy(slug: string) {
  const c = (await t.copiesOf(slug)).find((x) => x.status === "available");
  if (!c) throw new Error(`no free copy of ${slug}`);
  return c;
}
async function activeLoanOf(slug: string) {
  const copies = await t.copiesOf(slug);
  const [l] = await t.db
    .select()
    .from(loan)
    .where(
      and(
        isNull(loan.returnedAt),
        eq(loan.copyId, copies.find((c) => c.status === "on_loan")?.id ?? ""),
      ),
    );
  if (!l) throw new Error(`no active loan of ${slug}`);
  return l;
}
const dueDateOf = (d: Date) => localDate(d, DEMO_TIMEZONE);

describe("checkout", () => {
  it("lends with a due date 14 days out", async () => {
    const c = await freeCopy("the-hobbit");
    const l = await checkout(t.db, t.ravi, {
      memberId: t.aisha.memberId,
      copyId: c.id,
      idempotencyKey: key(),
      now: demoNow(),
    });
    expect(l.dueDate).toBe("2026-12-23");
    expect(l.memberId).toBe(t.aisha.memberId);
    const [after] = await t.db.select().from(copy).where(eq(copy.id, c.id));
    expect(after?.status).toBe("on_loan");
  });

  it("pushes the due date past Christmas and the winter break", async () => {
    const c = await freeCopy("the-hobbit");
    const l = await checkout(t.db, t.ravi, {
      memberId: t.aisha.memberId,
      copyId: c.id,
      idempotencyKey: key(),
      now: demoNow(2),
    });
    expect(l.dueDate).toBe("2027-01-02"); // 11 Dec + 14 = 25 Dec, closed until 1 Jan
  });

  it("checks out by barcode", async () => {
    const c = await freeCopy("dune");
    const l = await checkout(t.db, t.ravi, {
      memberId: t.aisha.memberId,
      barcode: c.barcode,
      idempotencyKey: key(),
      now: demoNow(),
    });
    expect(l.copy.barcode).toBe(c.barcode);
  });

  it("replays the same loan for a repeated idempotency key", async () => {
    const c = await freeCopy("the-hobbit");
    const k = key();
    const a = await checkout(t.db, t.ravi, {
      memberId: t.aisha.memberId,
      copyId: c.id,
      idempotencyKey: k,
      now: demoNow(),
    });
    const b = await checkout(t.db, t.ravi, {
      memberId: t.aisha.memberId,
      copyId: c.id,
      idempotencyKey: k,
      now: demoNow(),
    });
    expect(b.id).toBe(a.id);
    const other = await freeCopy("dune");
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: other.id,
        idempotencyKey: k,
        now: demoNow(),
      }),
      "idempotency_key_reused",
    );
  });

  it("requires an idempotency key and exactly one copy reference", async () => {
    const c = await freeCopy("the-hobbit");
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: c.id,
        idempotencyKey: " ",
        now: demoNow(),
      }),
      "validation_failed",
    );
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: c.id,
        barcode: c.barcode,
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "validation_failed",
    );
  });

  it("refuses a copy already on loan", async () => {
    const l = await activeLoanOf("atomic-habits");
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: l.copyId,
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "copy_unavailable",
    );
  });

  it("stops at the loan limit", async () => {
    // Aisha has 2 of 4 student loans.
    for (const slug of ["the-hobbit", "dune"]) {
      const c = await freeCopy(slug);
      await checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: c.id,
        idempotencyKey: key(),
        now: demoNow(),
      });
    }
    const c = await freeCopy("matilda");
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: c.id,
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "loan_limit_reached",
    );
  });

  it("stops while open fines are over the threshold", async () => {
    const [anyLoan] = await t.db
      .select()
      .from(loan)
      .where(eq(loan.memberId, t.aisha.memberId))
      .limit(1);
    await t.db.insert(fine).values({
      libraryId: t.aisha.libraryId,
      loanId: anyLoan?.id as string,
      memberId: t.aisha.memberId,
      amountPaise: 6_000,
      rule: {},
    });
    const c = await freeCopy("the-hobbit");
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: c.id,
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "fines_over_threshold",
    );
  });

  it("refuses a copy set aside for someone else's ready hold", async () => {
    const [sapiens] = await t.copiesOf("sapiens");
    expect(sapiens?.status).toBe("on_hold_shelf");
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: sapiens?.id as string,
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "held_for_another_member",
    );
  });

  it("lends the copy on the hold shelf to the member it is held for, fulfilling the hold", async () => {
    const [robot] = await t.copiesOf("the-wild-robot");
    const l = await checkout(t.db, t.ravi, {
      memberId: t.aisha.memberId,
      copyId: robot?.id as string,
      idempotencyKey: key(),
      now: demoNow(),
    });
    expect(l.edition.title).toBe("The Wild Robot");
    const [h] = await t.db
      .select()
      .from(hold)
      .where(eq(hold.memberId, t.aisha.memberId));
    expect(h?.status).toBe("fulfilled");
  });

  it("expires a stale ready hold before deciding (lazy expiry)", async () => {
    // The seeded Nineteen Eighty-Four hold was ready until two days ago and nobody else is waiting.
    const [orwell] = await t.copiesOf("nineteen-eighty-four");
    expect(orwell?.status).toBe("on_hold_shelf");
    const l = await checkout(t.db, t.ravi, {
      memberId: t.aisha.memberId,
      copyId: orwell?.id as string,
      idempotencyKey: key(),
      now: demoNow(),
    });
    expect(l.copyId).toBe(orwell?.id);
    const [stale] = await t.db
      .select()
      .from(hold)
      .where(eq(hold.editionId, t.editionId("nineteen-eighty-four")));
    expect(stale?.status).toBe("expired");
  });

  it("is a desk action: staff lend to a member, members cannot lend at all", async () => {
    const c = await freeCopy("the-hobbit");
    const other = await t.otherMember(3);
    // Not to someone else, and not to themselves either.
    await refused(
      checkout(t.db, t.aisha, {
        copyId: c.id,
        memberId: other.memberId,
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "forbidden",
    );
    await refused(
      checkout(t.db, t.aisha, {
        copyId: c.id,
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "forbidden",
    );
    const [untouched] = await t.db.select().from(copy).where(eq(copy.id, c.id));
    expect(untouched?.status).toBe("available");
    const l = await checkout(t.db, t.ravi, {
      copyId: c.id,
      memberId: t.aisha.memberId,
      idempotencyKey: key(),
      now: demoNow(),
    });
    expect(l.memberId).toBe(t.aisha.memberId);
    const [entry] = await t.db
      .select()
      .from(auditLog)
      .orderBy(desc(auditLog.id))
      .limit(1);
    expect(entry).toMatchObject({
      action: "loan.checkout",
      actorMemberId: t.ravi.memberId,
      entityId: l.id,
    });
  });

  it("does not find copies that don't exist", async () => {
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        copyId: "00000000-0000-4000-8000-000000000000",
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "not_found",
    );
    await refused(
      checkout(t.db, t.ravi, {
        memberId: t.aisha.memberId,
        barcode: "NOPE",
        idempotencyKey: key(),
        now: demoNow(),
      }),
      "not_found",
    );
  });
});

describe("return", () => {
  it("is staff only: a member cannot mark their own loan returned", async () => {
    const godaan = (
      await listLoans(t.db, t.aisha, { now: demoNow() })
    ).items.find((l) => l.edition.title === "Godaan");
    await refused(
      returnLoan(t.db, t.aisha, {
        loanId: godaan?.id as string,
        now: demoNow(5),
      }),
      "forbidden",
    );
    const [still] = await t.db
      .select()
      .from(loan)
      .where(eq(loan.id, godaan?.id as string));
    expect(still?.returnedAt).toBeNull();
    expect(
      await t.db
        .select()
        .from(fine)
        .where(eq(fine.loanId, godaan?.id as string)),
    ).toHaveLength(0);
  });

  it("closes an on-time loan without a fine and shelves the copy", async () => {
    const godaan = (
      await listLoans(t.db, t.aisha, { now: demoNow() })
    ).items.find((l) => l.edition.title === "Godaan");
    const r = await returnLoan(t.db, t.ravi, {
      loanId: godaan?.id as string,
      now: demoNow(),
    });
    expect(r.fine).toBeNull();
    expect(r.handedToHold).toBeNull();
    expect(r.loan.returnedAt).not.toBeNull();
    const [c] = await t.db
      .select()
      .from(copy)
      .where(eq(copy.id, r.loan.copyId));
    expect(c?.status).toBe("available");
  });

  it("charges a late return, after grace, with a rule snapshot", async () => {
    const cc = (await listLoans(t.db, t.aisha, { now: demoNow() })).items.find(
      (l) => l.edition.title === "Clean Code",
    );
    // Due 13 Dec, back 20 Dec: 7 open days late, 1 day's grace, ₹2 a day.
    const r = await returnLoan(t.db, t.ravi, {
      loanId: cc?.id as string,
      now: demoNow(11),
    });
    expect(r.fine?.amountPaise).toBe(1_200);
    const [f] = await t.db
      .select()
      .from(fine)
      .where(eq(fine.loanId, cc?.id as string));
    expect(f?.memberId).toBe(t.aisha.memberId);
    expect(f?.rule).toMatchObject({
      dueDate: "2026-12-13",
      returnDate: "2026-12-20",
      lateOpenDays: 7,
      chargeableDays: 6,
    });
  });

  it("does not charge for days the library was closed", async () => {
    const c = await freeCopy("the-hobbit");
    const l = await checkout(t.db, t.ravi, {
      memberId: t.aisha.memberId,
      copyId: c.id,
      idempotencyKey: key(),
      now: demoNow(),
    });
    expect(l.dueDate).toBe("2026-12-23");
    // Back 3 Jan: late on 24 Dec, 2 Jan and 3 Jan only.
    const r = await returnLoan(t.db, t.ravi, {
      loanId: l.id,
      now: demoNow(25),
    });
    const [f] = await t.db.select().from(fine).where(eq(fine.loanId, l.id));
    expect(r.fine?.amountPaise).toBe(400);
    expect((f?.rule as FineRule | undefined)?.closedDaysSkipped).toHaveLength(
      8,
    );
  });

  it("hands the copy to the oldest waiting hold", async () => {
    const l = await activeLoanOf("atomic-habits");
    const queue = await t.db
      .select()
      .from(hold)
      .where(
        and(
          eq(hold.editionId, t.editionId("atomic-habits")),
          eq(hold.status, "waiting"),
        ),
      )
      .orderBy(hold.createdAt);
    const r = await returnLoan(t.db, t.ravi, { loanId: l.id, now: demoNow() });
    expect(r.handedToHold?.holdId).toBe(queue[0]?.id);
    expect(dueDateOf(r.handedToHold?.readyUntil as Date)).toBe("2026-12-12");
    const [h] = await t.db
      .select()
      .from(hold)
      .where(eq(hold.id, queue[0]?.id as string));
    expect(h).toMatchObject({
      status: "ready",
      copyId: l.copyId,
      pickupShelf: "H-2",
    });
    const [c] = await t.db.select().from(copy).where(eq(copy.id, l.copyId));
    expect(c?.status).toBe("on_hold_shelf");
    const notes = await t.db
      .select()
      .from(notification)
      .where(eq(notification.memberId, queue[0]?.memberId as string));
    expect(notes.some((n) => n.kind === "hold_ready")).toBe(true);
    // The next person moves to the front.
    const next = await getHold(t.db, t.ravi, queue[1]?.id as string, {
      now: demoNow(),
    });
    expect(next.position).toBe(1);
  });

  it("writes reading history only for members who opted in", async () => {
    const before = await t.db
      .select()
      .from(readingLog)
      .where(eq(readingLog.memberId, t.aisha.memberId));
    const godaan = (
      await listLoans(t.db, t.aisha, { now: demoNow() })
    ).items.find((l) => l.edition.title === "Godaan");
    await returnLoan(t.db, t.ravi, {
      loanId: godaan?.id as string,
      now: demoNow(),
    });
    const after = await t.db
      .select()
      .from(readingLog)
      .where(eq(readingLog.memberId, t.aisha.memberId));
    expect(after.length).toBe(before.length + 1);

    const other = await t.otherMember(1); // opted out (i % 3 !== 0)
    const c = await freeCopy("the-hobbit");
    const l = await checkout(t.db, t.ravi, {
      memberId: other.memberId,
      copyId: c.id,
      idempotencyKey: key(),
      now: demoNow(),
    });
    await returnLoan(t.db, t.ravi, { loanId: l.id, now: demoNow(1) });
    expect(
      await t.db
        .select()
        .from(readingLog)
        .where(eq(readingLog.memberId, other.memberId)),
    ).toHaveLength(0);
  });

  it("refuses to return twice", async () => {
    const godaan = (await listLoans(t.db, t.aisha, { now: demoNow() }))
      .items[0];
    await returnLoan(t.db, t.ravi, {
      loanId: godaan?.id as string,
      now: demoNow(),
    });
    await refused(
      returnLoan(t.db, t.ravi, {
        loanId: godaan?.id as string,
        now: demoNow(),
      }),
      "already_returned",
    );
  });
});

describe("renew", () => {
  it("extends from today and counts renewals up to the limit", async () => {
    const cc = (await listLoans(t.db, t.aisha, { now: demoNow() })).items.find(
      (l) => l.edition.title === "Clean Code",
    );
    const id = cc?.id as string;
    const once = await renewLoan(t.db, t.aisha, { loanId: id, now: demoNow() });
    expect(once).toMatchObject({ dueDate: "2026-12-23", renewals: 1 });
    const twice = await renewLoan(t.db, t.aisha, {
      loanId: id,
      now: demoNow(1),
    });
    expect(twice).toMatchObject({ dueDate: "2026-12-24", renewals: 2 }); // 10 Dec + 14 = 24 Dec, open
    await refused(
      renewLoan(t.db, t.aisha, { loanId: id, now: demoNow(2) }),
      "renewal_limit_reached",
    );
  });

  it("refuses when someone is waiting", async () => {
    const l = await activeLoanOf("atomic-habits");
    await refused(
      renewLoan(t.db, t.ravi, { loanId: l.id, now: demoNow() }),
      "holds_waiting",
    );
  });

  it("refuses overdue loans", async () => {
    const cc = (await listLoans(t.db, t.aisha, { now: demoNow() })).items.find(
      (l) => l.edition.title === "Clean Code",
    );
    await refused(
      renewLoan(t.db, t.aisha, { loanId: cc?.id as string, now: demoNow(5) }),
      "loan_overdue",
    );
  });
});

describe("holds", () => {
  it("queues behind others with an estimated wait labelled demo", async () => {
    const h = await placeHold(t.db, t.aisha, {
      editionId: t.editionId("klara-and-the-sun"),
      now: demoNow(),
    });
    expect(h.status).toBe("waiting");
    expect(h.position).toBe(4);
    expect(h.wait).toMatchObject({
      kind: "estimate",
      isDemo: true,
      position: 4,
      copies: 2,
    });
    expect(h.wait?.days).toBeGreaterThan(0);
  });

  it("puts a copy on the shelf straight onto the hold shelf", async () => {
    const h = await placeHold(t.db, t.aisha, {
      editionId: t.editionId("the-hobbit"),
      now: demoNow(),
    });
    expect(h.status).toBe("ready");
    expect(h.pickupShelf).toBe("H-2");
    expect(dueDateOf(h.readyUntil as Date)).toBe("2026-12-12");
  });

  it("refuses duplicates, books already on loan and too many holds", async () => {
    await refused(
      placeHold(t.db, t.aisha, {
        editionId: t.editionId("the-wild-robot"),
        now: demoNow(),
      }),
      "hold_exists",
    );
    await refused(
      placeHold(t.db, t.aisha, {
        editionId: t.editionId("godaan"),
        now: demoNow(),
      }),
      "already_on_loan",
    );
    for (const slug of [
      "klara-and-the-sun",
      "atomic-habits",
      "psychology-of-money",
      "the-hobbit",
    ]) {
      await placeHold(t.db, t.aisha, {
        editionId: t.editionId(slug),
        now: demoNow(),
      });
    }
    await refused(
      placeHold(t.db, t.aisha, {
        editionId: t.editionId("dune"),
        now: demoNow(),
      }),
      "hold_limit_reached",
    );
  });

  it("passes a cancelled ready hold's copy to the next person", async () => {
    const other = await t.otherMember(5);
    const waiting = await placeHold(t.db, other, {
      editionId: t.editionId("the-wild-robot"),
      now: demoNow(),
    });
    expect(waiting.status).toBe("waiting");
    const mine = (await listHolds(t.db, t.aisha, { now: demoNow() })).items[0];
    const cancelled = await cancelHold(t.db, t.aisha, {
      holdId: mine?.id as string,
      now: demoNow(),
    });
    expect(cancelled.status).toBe("cancelled");
    const theirs = await getHold(t.db, other, waiting.id, { now: demoNow() });
    expect(theirs.status).toBe("ready");
    await refused(
      cancelHold(t.db, t.aisha, { holdId: mine?.id as string, now: demoNow() }),
      "invalid_state",
    );
  });

  it("expires uncollected holds after ready_until and shelves the copy", async () => {
    // Aisha's Wild Robot is ready until 12 Dec; on the 13th it lapses.
    const expired = await expireReadyHolds(t.db, {
      libraryId: t.aisha.libraryId,
      now: demoNow(4),
    });
    expect(expired).toBeGreaterThanOrEqual(1);
    const [h] = await t.db
      .select()
      .from(hold)
      .where(eq(hold.memberId, t.aisha.memberId));
    expect(h?.status).toBe("expired");
    const [robot] = await t.copiesOf("the-wild-robot");
    expect(robot?.status).toBe("available");
  });

  it("expires lazily on read", async () => {
    const page = await listHolds(t.db, t.aisha, {
      now: demoNow(4),
      status: "all",
    });
    expect(page.items[0]?.status).toBe("expired");
  });
});

describe("fines", () => {
  async function openFine() {
    const [f] = await t.db
      .select()
      .from(fine)
      .where(eq(fine.status, "open"))
      .limit(1);
    if (!f) throw new Error("no open fine in seed");
    return f;
  }

  it("lets staff record a cash payment once", async () => {
    const f = await openFine();
    const paid = await collectFine(t.db, t.ravi, {
      fineId: f.id,
      now: demoNow(),
    });
    expect(paid.status).toBe("paid");
    await refused(collectFine(t.db, t.ravi, { fineId: f.id }), "invalid_state");
  });

  it("requires a reason to waive and records it", async () => {
    const f = await openFine();
    await refused(
      waiveFine(t.db, t.ravi, { fineId: f.id, reason: "  " }),
      "validation_failed",
    );
    const waived = await waiveFine(t.db, t.ravi, {
      fineId: f.id,
      reason: "Flooded hostel; returned when roads opened",
    });
    expect(waived).toMatchObject({
      status: "waived",
      reason: "Flooded hostel; returned when roads opened",
    });
    const [entry] = await t.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, f.id));
    expect(entry).toMatchObject({
      action: "fine.waive",
      detail: { reason: "Flooded hostel; returned when roads opened" },
    });
  });

  it("shows members only their own fines", async () => {
    const f = await openFine();
    const owner = { ...t.aisha, memberId: f.memberId, userId: "x" };
    const mine = await listFines(t.db, owner, { status: "all" });
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.items.every((x) => x.memberId === f.memberId)).toBe(true);
    const all = await listFines(t.db, t.ravi, { status: "all", limit: 100 });
    expect(new Set(all.items.map((x) => x.memberId)).size).toBeGreaterThan(1);
  });
});

describe("reads", () => {
  it("pages loans with a cursor and no repeats", async () => {
    const seen = new Set<string>();
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await listLoans(t.db, t.ravi, {
        status: "all",
        limit: 25,
        cursor,
        now: demoNow(),
      });
      for (const l of page.items) {
        expect(seen.has(l.id)).toBe(false);
        seen.add(l.id);
      }
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor && pages < 200);
    const total = await t.db.select({ id: loan.id }).from(loan);
    expect(seen.size).toBe(total.length);
  });

  it("flags overdue loans with the fine accrued so far", async () => {
    const cc = (await listLoans(t.db, t.aisha, { now: demoNow(7) })).items.find(
      (l) => l.edition.title === "Clean Code",
    );
    expect(cc?.isOverdue).toBe(true);
    expect(cc?.accruedFinePaise).toBe(400); // 14–16 Dec late, 1 day's grace, ₹2 a day
    const again = await getLoan(t.db, t.aisha, cc?.id as string, demoNow(7));
    expect(again.accruedFinePaise).toBe(400);
  });
});
