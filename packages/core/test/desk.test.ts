// The circulation desk's scans: staff only, this library only, no borrower named on a copy.
import { copy, loan } from "@kosha/db";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deskCopy, deskMember } from "../src/desk";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

describe("deskMember", () => {
  it("finds Aisha by her card, any case, with her standing", async () => {
    const m = await deskMember(t.db, t.ravi, " cl-s-24-0142 ", demoNow());
    expect(m).toMatchObject({
      id: t.aisha.memberId,
      displayName: "Aisha S.",
      cardNumber: "CL-S-24-0142",
    });
    expect(m.activeLoans).toBeGreaterThan(0);
    expect(m.openHolds).toBeGreaterThan(0);
  });

  it("is staff only, and says so plainly for an unknown card", async () => {
    await expect(
      deskMember(t.db, t.aisha, "CL-S-24-0142"),
    ).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      deskMember(t.db, t.ravi, "NO-SUCH-CARD"),
    ).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(deskMember(t.db, t.ravi, "   ")).rejects.toMatchObject({
      code: "validation_failed",
    });
  });
});

describe("deskCopy", () => {
  it("finds a copy on loan by barcode with its loan, naming no borrower", async () => {
    const [onLoan] = await t.db
      .select({ barcode: copy.barcode, loanId: loan.id })
      .from(loan)
      .innerJoin(copy, eq(copy.id, loan.copyId))
      .where(and(eq(loan.memberId, t.aisha.memberId), isNull(loan.returnedAt)))
      .limit(1);
    const c = await deskCopy(
      t.db,
      t.ravi,
      (onLoan?.barcode ?? "").toLowerCase(),
      demoNow(),
    );
    expect(c.loan?.id).toBe(onLoan?.loanId);
    expect(c.loan?.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(JSON.stringify(c)).not.toContain(t.aisha.memberId);
  });

  it("finds a copy by accession number too, and refuses members", async () => {
    const [any] = await t.db.select().from(copy).limit(1);
    const c = await deskCopy(t.db, t.ravi, any?.accessionNo ?? "");
    expect(c.copyId).toBe(any?.id);
    await expect(
      deskCopy(t.db, t.aisha, any?.barcode ?? ""),
    ).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(deskCopy(t.db, t.ravi, "KL-NOPE")).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
