// The privacy centre: a member's own choices about their own data. Nothing here reads or changes
// anyone else's record; staff use it for their own account only.
import { copy, edition, fine, hold, loan, member, readingLog } from "@kosha/db";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Actor } from "./actor";
import { audit, type Db, inTransaction, loadLibrary } from "./context";
import { localDate } from "./dates";
import { DomainError } from "./errors";

async function me(db: Db, actor: Actor) {
  const [m] = await db
    .select()
    .from(member)
    .where(
      and(eq(member.id, actor.memberId), eq(member.libraryId, actor.libraryId)),
    );
  if (!m) throw new DomainError("not_found");
  return m;
}

export interface PrivacyStatus {
  historyOptIn: boolean;
  /** Books in your reading log (kept only while history is on). */
  loggedReads: number;
  /** Returned loans still linked to you (unlinked automatically after 30 days). */
  linkedReturns: number;
}

export async function privacyStatus(
  db: Db,
  actor: Actor,
): Promise<PrivacyStatus> {
  const m = await me(db, actor);
  const [logs, returns] = await Promise.all([
    db
      .select({ id: readingLog.id })
      .from(readingLog)
      .where(eq(readingLog.memberId, m.id)),
    db
      .select({ id: loan.id })
      .from(loan)
      .where(and(eq(loan.memberId, m.id), isNotNull(loan.returnedAt))),
  ]);
  return {
    historyOptIn: m.historyOptIn,
    loggedReads: logs.length,
    linkedReturns: returns.length,
  };
}

/** Turn reading history on or off. Off hides the log at once and stops new entries. */
export async function setHistoryOptIn(
  db: Db,
  actor: Actor,
  on: boolean,
): Promise<PrivacyStatus> {
  const m = await me(db, actor);
  if (m.historyOptIn !== on) {
    await db
      .update(member)
      .set({ historyOptIn: on })
      .where(eq(member.id, m.id));
    await audit(db, actor, on ? "history_on" : "history_off", "member", m.id);
  }
  return privacyStatus(db, actor);
}

/**
 * Delete your reading history: the reading log goes, and your returned loans are unlinked from you
 * now rather than after 30 days. Loans you still have, holds and fines are untouched.
 */
export async function deleteMyHistory(
  db: Db,
  actor: Actor,
): Promise<{ deletedReads: number; unlinkedReturns: number }> {
  const m = await me(db, actor);
  const result = await inTransaction(db, async (tx) => {
    const reads = await tx
      .delete(readingLog)
      .where(eq(readingLog.memberId, m.id))
      .returning({ id: readingLog.id });
    const returns = await tx
      .update(loan)
      .set({ memberId: null })
      .where(and(eq(loan.memberId, m.id), isNotNull(loan.returnedAt)))
      .returning({ id: loan.id });
    return { deletedReads: reads.length, unlinkedReturns: returns.length };
  });
  await audit(db, actor, "history_deleted", "member", m.id, result);
  return result;
}

export interface MyDataExport {
  exportedAt: string;
  library: string;
  member: {
    displayName: string;
    cardNumber: string;
    memberType: string;
    historyOptIn: boolean;
    joined: string;
    /** Your confirmed address, if you gave one. */
    email: string | null;
  };
  loans: {
    title: string;
    authorLine: string;
    accessionNo: string;
    issued: string;
    due: string;
    returned: string | null;
  }[];
  holds: { title: string; status: string; placed: string }[];
  fines: {
    title: string | null;
    amountRupees: number;
    status: string;
    reason: string | null;
    created: string;
  }[];
  readingLog: {
    title: string;
    authorLine: string;
    borrowed: string;
    returned: string;
  }[];
}

/** Everything Kosha keeps about you, as plain data you can read. Never anyone else's. */
export async function exportMyData(
  db: Db,
  actor: Actor,
  now = new Date(),
): Promise<MyDataExport> {
  const m = await me(db, actor);
  const lib = await loadLibrary(db, actor.libraryId);
  const day = (d: Date) => localDate(d, lib.timezone);
  const [loans, holds, fines, reads] = await Promise.all([
    db
      .select({
        title: edition.title,
        authorLine: edition.authorLine,
        accessionNo: copy.accessionNo,
        issuedAt: loan.issuedAt,
        dueAt: loan.dueAt,
        returnedAt: loan.returnedAt,
      })
      .from(loan)
      .innerJoin(copy, eq(copy.id, loan.copyId))
      .innerJoin(edition, eq(edition.id, copy.editionId))
      .where(eq(loan.memberId, m.id))
      .orderBy(desc(loan.issuedAt)),
    db
      .select({
        title: edition.title,
        status: hold.status,
        createdAt: hold.createdAt,
      })
      .from(hold)
      .innerJoin(edition, eq(edition.id, hold.editionId))
      .where(eq(hold.memberId, m.id))
      .orderBy(desc(hold.createdAt)),
    db
      .select({
        loanId: fine.loanId,
        amountPaise: fine.amountPaise,
        status: fine.status,
        reason: fine.reason,
        createdAt: fine.createdAt,
      })
      .from(fine)
      .where(eq(fine.memberId, m.id))
      .orderBy(desc(fine.createdAt)),
    db
      .select({
        title: edition.title,
        authorLine: edition.authorLine,
        borrowedAt: readingLog.borrowedAt,
        returnedAt: readingLog.returnedAt,
      })
      .from(readingLog)
      .innerJoin(edition, eq(edition.id, readingLog.editionId))
      .where(eq(readingLog.memberId, m.id))
      .orderBy(desc(readingLog.returnedAt)),
  ]);
  // A fine's book, through its loan (which may since have been unlinked from you).
  const fineLoanIds = [...new Set(fines.map((f) => f.loanId))];
  const fineBooks = fineLoanIds.length
    ? await db
        .select({ loanId: loan.id, title: edition.title })
        .from(loan)
        .innerJoin(copy, eq(copy.id, loan.copyId))
        .innerJoin(edition, eq(edition.id, copy.editionId))
        .where(inArray(loan.id, fineLoanIds))
    : [];
  const titleOf = new Map(fineBooks.map((b) => [b.loanId, b.title]));
  return {
    exportedAt: now.toISOString(),
    library: lib.name,
    member: {
      displayName: m.displayName,
      cardNumber: m.cardNumber,
      memberType: m.memberType,
      historyOptIn: m.historyOptIn,
      joined: day(m.createdAt),
      email: m.emailVerifiedAt ? m.email : null,
    },
    loans: loans.map((l) => ({
      title: l.title,
      authorLine: l.authorLine,
      accessionNo: l.accessionNo,
      issued: day(l.issuedAt),
      due: day(l.dueAt),
      returned: l.returnedAt ? day(l.returnedAt) : null,
    })),
    holds: holds.map((h) => ({
      title: h.title,
      status: h.status,
      placed: day(h.createdAt),
    })),
    fines: fines.map((f) => ({
      title: titleOf.get(f.loanId) ?? null,
      amountRupees: f.amountPaise / 100,
      status: f.status,
      reason: f.reason,
      created: day(f.createdAt),
    })),
    readingLog: reads.map((r) => ({
      title: r.title,
      authorLine: r.authorLine,
      borrowed: day(r.borrowedAt),
      returned: day(r.returnedAt),
    })),
  };
}
