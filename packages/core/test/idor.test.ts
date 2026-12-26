// Authorisation: a member can only see and change their own loans, holds and fines (spec §8, §10).
import { copy, fine, hold, library, loan, member } from "@kosha/db";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import type { DomainErrorCode } from "../src/errors";
import { collectFine, getFine, listFines, waiveFine } from "../src/fines";
import { cancelHold, getHold, listHolds, placeHold } from "../src/holds";
import {
  checkout,
  getLoan,
  listLoans,
  renewLoan,
  returnLoan,
} from "../src/loans";
import { buyNext, kpis, notFoundSearches } from "../src/reports";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
let victim: Actor;
let victimLoan: string;
let victimHold: string;
let victimFine: string;
let outsider: Actor;

beforeAll(async () => {
  t = await seededDb();
  // The member who borrowed a Klara copy also has a hold and an open fine to protect.
  const [l] = await t.db
    .select()
    .from(loan)
    .where(
      and(
        isNull(loan.returnedAt),
        eq(loan.memberId, (await t.otherMember(0)).memberId),
      ),
    );
  victim = await t.otherMember(0);
  victimLoan = l?.id as string;
  const [h] = await t.db
    .select()
    .from(hold)
    .where(eq(hold.memberId, victim.memberId));
  victimHold = h?.id as string;
  const [f] = await t.db
    .insert(fine)
    .values({
      libraryId: victim.libraryId,
      loanId: victimLoan,
      memberId: victim.memberId,
      amountPaise: 400,
      rule: {},
    })
    .returning();
  victimFine = f?.id as string;
  // A librarian of a different library.
  const [other] = await t.db
    .insert(library)
    .values({ slug: "elsewhere", name: "Elsewhere Library" })
    .returning();
  const [librarian] = await t.db
    .insert(member)
    .values({
      libraryId: other?.id as string,
      displayName: "L",
      cardNumber: "X-1",
      role: "librarian",
      memberType: "staff",
    })
    .returning();
  outsider = {
    userId: "outsider",
    memberId: librarian?.id as string,
    libraryId: other?.id as string,
    role: "librarian",
    ageBand: "adult",
  };
  expect(victimLoan && victimHold && victimFine).toBeTruthy();
});
afterAll(async () => {
  await t.close();
});

async function refused(p: Promise<unknown>, code: DomainErrorCode) {
  await expect(p).rejects.toMatchObject({ name: "DomainError", code });
}

describe("a member reaching for someone else's records", () => {
  it("cannot read, return or renew another member's loan", async () => {
    await refused(getLoan(t.db, t.aisha, victimLoan), "not_found");
    // Returns are a desk action: refused for any member, before ownership is even looked at.
    await refused(
      returnLoan(t.db, t.aisha, { loanId: victimLoan, now: demoNow() }),
      "forbidden",
    );
    await refused(
      renewLoan(t.db, t.aisha, { loanId: victimLoan, now: demoNow() }),
      "not_found",
    );
    await refused(
      listLoans(t.db, t.aisha, { memberId: victim.memberId }),
      "forbidden",
    );
    const [still] = await t.db
      .select()
      .from(loan)
      .where(eq(loan.id, victimLoan));
    expect(still?.returnedAt).toBeNull();
    expect(still?.renewals).toBe(0);
  });

  it("cannot read or cancel another member's hold, or hold for them", async () => {
    await refused(getHold(t.db, t.aisha, victimHold), "not_found");
    await refused(
      cancelHold(t.db, t.aisha, { holdId: victimHold }),
      "not_found",
    );
    await refused(
      listHolds(t.db, t.aisha, { memberId: victim.memberId }),
      "forbidden",
    );
    await refused(
      placeHold(t.db, t.aisha, {
        editionId: t.editionId("dune"),
        memberId: victim.memberId,
      }),
      "forbidden",
    );
    const [still] = await t.db
      .select()
      .from(hold)
      .where(eq(hold.id, victimHold));
    expect(still?.status).toBe("waiting");
  });

  it("cannot read, pay or waive another member's fine", async () => {
    await refused(getFine(t.db, t.aisha, victimFine), "not_found");
    await refused(
      listFines(t.db, t.aisha, { memberId: victim.memberId }),
      "forbidden",
    );
    await refused(
      collectFine(t.db, t.aisha, { fineId: victimFine }),
      "forbidden",
    );
    await refused(
      waiveFine(t.db, t.aisha, { fineId: victimFine, reason: "please" }),
      "forbidden",
    );
    // Not even their own.
    await refused(
      waiveFine(t.db, victim, { fineId: victimFine, reason: "please" }),
      "forbidden",
    );
    const [still] = await t.db
      .select()
      .from(fine)
      .where(eq(fine.id, victimFine));
    expect(still?.status).toBe("open");
  });

  it("cannot borrow in someone else's name", async () => {
    const [c] = (await t.copiesOf("dune")).filter(
      (x) => x.status === "available",
    );
    await refused(
      checkout(t.db, t.aisha, {
        copyId: c?.id as string,
        memberId: victim.memberId,
        idempotencyKey: "k1",
      }),
      "forbidden",
    );
  });

  it("only sees their own records in lists", async () => {
    const loans = await listLoans(t.db, t.aisha, { status: "all", limit: 100 });
    expect(loans.items.every((l) => l.memberId === t.aisha.memberId)).toBe(
      true,
    );
    const holds = await listHolds(t.db, t.aisha, { status: "all" });
    expect(holds.items.every((h) => h.memberId === t.aisha.memberId)).toBe(
      true,
    );
    const fines = await listFines(t.db, t.aisha, { status: "all" });
    expect(fines.items.every((f) => f.memberId === t.aisha.memberId)).toBe(
      true,
    );
  });

  it("cannot open staff reports", async () => {
    await refused(kpis(t.db, t.aisha), "forbidden");
    await refused(buyNext(t.db, t.aisha), "forbidden");
    await refused(notFoundSearches(t.db, t.aisha), "forbidden");
  });
});

describe("desk actions are staff only", () => {
  it("refuses checkout and return to members, even for their own loans", async () => {
    const [c] = (await t.copiesOf("matilda")).filter(
      (x) => x.status === "available",
    );
    await refused(
      checkout(t.db, t.aisha, {
        copyId: c?.id as string,
        idempotencyKey: "self",
      }),
      "forbidden",
    );
    await refused(
      checkout(t.db, victim, {
        copyId: c?.id as string,
        idempotencyKey: "self-2",
      }),
      "forbidden",
    );
    const own = (await listLoans(t.db, t.aisha)).items[0];
    await refused(
      returnLoan(t.db, t.aisha, { loanId: own?.id as string }),
      "forbidden",
    );
    await refused(
      returnLoan(t.db, victim, { loanId: victimLoan }),
      "forbidden",
    );
    const [ownStill] = await t.db
      .select()
      .from(loan)
      .where(eq(loan.id, own?.id as string));
    expect(ownStill?.returnedAt).toBeNull();
    const [copyStill] = await t.db
      .select()
      .from(copy)
      .where(eq(copy.id, c?.id as string));
    expect(copyStill?.status).toBe("available");
  });

  it("still lets members renew their own loans", async () => {
    const own = (await listLoans(t.db, t.aisha, { now: demoNow() })).items.find(
      (l) => l.edition.title === "Clean Code",
    );
    const renewed = await renewLoan(t.db, t.aisha, {
      loanId: own?.id as string,
      now: demoNow(),
    });
    expect(renewed.renewals).toBe(1);
  });
});

describe("staff", () => {
  it("can read any member's records in their own library", async () => {
    await expect(getLoan(t.db, t.ravi, victimLoan)).resolves.toMatchObject({
      id: victimLoan,
    });
    await expect(getHold(t.db, t.ravi, victimHold)).resolves.toMatchObject({
      id: victimHold,
    });
    await expect(getFine(t.db, t.ravi, victimFine)).resolves.toMatchObject({
      id: victimFine,
    });
    const theirs = await listLoans(t.db, t.ravi, { memberId: victim.memberId });
    expect(theirs.items.every((l) => l.memberId === victim.memberId)).toBe(
      true,
    );
  });

  it("cannot reach into another library", async () => {
    await refused(getLoan(t.db, outsider, victimLoan), "not_found");
    await refused(
      returnLoan(t.db, outsider, { loanId: victimLoan }),
      "not_found",
    );
    await refused(getHold(t.db, outsider, victimHold), "not_found");
    await refused(getFine(t.db, outsider, victimFine), "not_found");
    await refused(
      collectFine(t.db, outsider, { fineId: victimFine }),
      "not_found",
    );
    const [c] = (await t.copiesOf("dune")).filter(
      (x) => x.status === "available",
    );
    await refused(
      checkout(t.db, outsider, {
        copyId: c?.id as string,
        memberId: t.aisha.memberId,
        idempotencyKey: "k2",
      }),
      "not_found",
    );
    const all = await listLoans(t.db, outsider, { status: "all" });
    expect(all.items).toHaveLength(0);
  });
});
