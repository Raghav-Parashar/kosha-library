// Loans: checkout, return, renew and reads. Each mutation is one transaction with row locks.
import { copy, edition, fine, hold, loan, member, readingLog } from "@kosha/db";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
  sum,
} from "drizzle-orm";
import {
  type Actor,
  assertCanSee,
  isStaff,
  requireStaff,
  subjectMemberId,
} from "./actor";
import {
  audit,
  type Db,
  inTransaction,
  loadCalendar,
  loadLibrary,
  policyFor,
} from "./context";
import {
  type Calendar,
  dueDateFor,
  endOfLocalDay,
  type LocalDate,
  localDate,
} from "./dates";
import { DomainError, isUniqueViolation } from "./errors";
import { expireReadyHolds, passCopyOn } from "./holds";
import {
  before,
  clampLimit,
  decodeCursor,
  type Page,
  type PageRequest,
  toPage,
  UUID,
} from "./pagination";
import { checkoutBlocker, computeFine, renewalBlocker } from "./rules";

export interface LoanView {
  id: string;
  memberId: string | null;
  copyId: string;
  issuedAt: Date;
  dueAt: Date;
  /** Due date in the library's zone. */
  dueDate: LocalDate;
  returnedAt: Date | null;
  renewals: number;
  isOverdue: boolean;
  /** What the fine would be if returned now (active loans only). */
  accruedFinePaise: number;
  copy: { id: string; accessionNo: string; barcode: string; shelf: string };
  edition: {
    id: string;
    workId: string;
    title: string;
    authorLine: string;
    coverId: number | null;
  };
}

export interface ReturnResult {
  loan: LoanView;
  fine: { id: string; amountPaise: number } | null;
  /** Set when the copy went to the next person waiting. */
  handedToHold: { holdId: string; readyUntil: Date } | null;
}

const loanColumns = {
  loan,
  copy: {
    id: copy.id,
    accessionNo: copy.accessionNo,
    barcode: copy.barcode,
    shelf: copy.shelf,
  },
  edition: {
    id: edition.id,
    workId: edition.workId,
    title: edition.title,
    authorLine: edition.authorLine,
    coverId: edition.coverId,
  },
  memberType: member.memberType,
};

async function loanViews(
  db: Db,
  libraryId: string,
  ids: string[],
  now: Date,
): Promise<LoanView[]> {
  if (ids.length === 0) return [];
  const lib = await loadLibrary(db, libraryId);
  const calendar = await loadCalendar(db, lib.id, lib.timezone);
  const rows = await db
    .select(loanColumns)
    .from(loan)
    .innerJoin(copy, eq(copy.id, loan.copyId))
    .innerJoin(edition, eq(edition.id, copy.editionId))
    .leftJoin(member, eq(member.id, loan.memberId))
    .where(inArray(loan.id, ids));
  const policies = new Map<string, Awaited<ReturnType<typeof policyFor>>>();
  const byId = new Map<string, LoanView>();
  for (const r of rows) {
    const dueDate = localDate(r.loan.dueAt, lib.timezone);
    const active = r.loan.returnedAt === null;
    let accruedFinePaise = 0;
    if (active && now > r.loan.dueAt && r.memberType) {
      let p = policies.get(r.memberType);
      if (!p) {
        p = await policyFor(db, lib.id, r.memberType);
        policies.set(r.memberType, p);
      }
      accruedFinePaise = computeFine(
        calendar,
        p,
        dueDate,
        localDate(now, lib.timezone),
      ).amountPaise;
    }
    byId.set(r.loan.id, {
      id: r.loan.id,
      memberId: r.loan.memberId,
      copyId: r.loan.copyId,
      issuedAt: r.loan.issuedAt,
      dueAt: r.loan.dueAt,
      dueDate,
      returnedAt: r.loan.returnedAt,
      renewals: r.loan.renewals,
      isOverdue: active && now > r.loan.dueAt,
      accruedFinePaise,
      copy: r.copy,
      edition: r.edition,
    });
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}

async function loanView(
  db: Db,
  libraryId: string,
  id: string,
  now: Date,
): Promise<LoanView> {
  const [v] = await loanViews(db, libraryId, [id], now);
  if (!v) throw new DomainError("not_found");
  return v;
}

export interface CheckoutInput {
  copyId?: string | undefined;
  barcode?: string | undefined;
  /** The borrower, chosen by staff at the desk. Defaults to the acting staff member. */
  memberId?: string | undefined;
  /** Required. A retry with the same key returns the same loan instead of a second one. */
  idempotencyKey: string;
  now?: Date | undefined;
}

/**
 * Checkout (spec §5): lock the member and the copy, expire a stale hold on the copy, check the policy
 * (loan limit, open fines, someone else's ready hold), then lend with a due date that skips closed days.
 * Staff only: lending is a desk action (DESIGN.md: Circulation desk, Desk checkout). Members place holds.
 */
export async function checkout(
  db: Db,
  actor: Actor,
  input: CheckoutInput,
): Promise<LoanView> {
  requireStaff(actor);
  const borrowerId = subjectMemberId(actor, input.memberId);
  const now = input.now ?? new Date();
  const key = input.idempotencyKey.trim();
  if (!key || key.length > 200)
    throw new DomainError(
      "validation_failed",
      "An Idempotency-Key is required",
    );
  if (!input.copyId === !input.barcode) {
    throw new DomainError(
      "validation_failed",
      "Give exactly one of copyId or barcode",
    );
  }
  if (input.copyId && !UUID.test(input.copyId))
    throw new DomainError("not_found", "Copy not found");

  const loanId = await inTransaction(db, async (tx) => {
    // Lock order everywhere: member → copy → hold.
    const [borrower] = await tx
      .select()
      .from(member)
      .where(
        and(eq(member.id, borrowerId), eq(member.libraryId, actor.libraryId)),
      )
      .for("update");
    if (!borrower) throw new DomainError("not_found", "Member not found");

    const [replay] = await tx
      .select({ id: loan.id, copyId: loan.copyId, barcode: copy.barcode })
      .from(loan)
      .innerJoin(copy, eq(copy.id, loan.copyId))
      .where(
        and(
          eq(loan.libraryId, actor.libraryId),
          eq(loan.memberId, borrower.id),
          eq(loan.idempotencyKey, key),
        ),
      );
    if (replay) {
      if (replay.copyId === input.copyId || replay.barcode === input.barcode)
        return replay.id;
      throw new DomainError("idempotency_key_reused");
    }

    const copyWhere = input.copyId
      ? eq(copy.id, input.copyId)
      : eq(copy.barcode, input.barcode as string);
    const lockCopy = () =>
      tx
        .select()
        .from(copy)
        .where(and(copyWhere, eq(copy.libraryId, actor.libraryId)))
        .for("update");
    let [c] = await lockCopy();
    if (!c) throw new DomainError("not_found", "Copy not found");

    if (c.status === "on_hold_shelf") {
      // Lazy expiry: a hold left uncollected past ready_until passes the copy on before we decide.
      if (
        await expireReadyHolds(tx, {
          libraryId: actor.libraryId,
          now,
          copyId: c.id,
        })
      )
        [c] = await lockCopy();
      if (!c) throw new DomainError("not_found", "Copy not found");
    }
    const [readyHold] = await tx
      .select()
      .from(hold)
      .where(and(eq(hold.copyId, c.id), eq(hold.status, "ready")))
      .for("update");

    const p = await policyFor(tx, actor.libraryId, borrower.memberType);
    const [loans] = await tx
      .select({ n: count() })
      .from(loan)
      .where(and(eq(loan.memberId, borrower.id), isNull(loan.returnedAt)));
    const [fines] = await tx
      .select({ total: sum(fine.amountPaise) })
      .from(fine)
      .where(and(eq(fine.memberId, borrower.id), eq(fine.status, "open")));

    const blocker = checkoutBlocker({
      policy: p,
      copyStatus: c.status,
      activeLoans: loans?.n ?? 0,
      openFinesPaise: Number(fines?.total ?? 0),
      readyHoldMemberId: readyHold?.memberId ?? null,
      borrowerId: borrower.id,
    });
    if (blocker) throw new DomainError(blocker);

    const lib = await loadLibrary(tx, actor.libraryId);
    const calendar = await loadCalendar(tx, lib.id, lib.timezone);
    const due = dueDateFor(calendar, localDate(now, lib.timezone), p.loanDays);
    let created: { id: string } | undefined;
    try {
      [created] = await tx
        .insert(loan)
        .values({
          libraryId: actor.libraryId,
          copyId: c.id,
          memberId: borrower.id,
          issuedAt: now,
          dueAt: endOfLocalDay(due, lib.timezone),
          issuedBy: actor.memberId,
          idempotencyKey: key,
        })
        .returning({ id: loan.id });
    } catch (err) {
      // The partial unique index is the backstop if a lock was ever missed.
      if (isUniqueViolation(err, "loan_one_active_per_copy_uq"))
        throw new DomainError("copy_unavailable");
      throw err;
    }
    if (!created) throw new Error("loan insert returned nothing");
    await tx.update(copy).set({ status: "on_loan" }).where(eq(copy.id, c.id));
    // The borrower's own hold on this edition is now satisfied.
    await tx
      .update(hold)
      .set({ status: "fulfilled", closedAt: now })
      .where(
        and(
          eq(hold.memberId, borrower.id),
          eq(hold.editionId, c.editionId),
          inArray(hold.status, ["waiting", "ready"]),
        ),
      );
    await audit(tx, actor, "loan.checkout", "loan", created.id, {
      copyId: c.id,
      memberId: borrower.id,
      dueDate: due,
    });
    return created.id;
  });
  return loanView(db, actor.libraryId, loanId, now);
}

async function lockActiveLoan(tx: Db, actor: Actor, loanId: string) {
  if (!UUID.test(loanId)) throw new DomainError("not_found");
  const [l] = await tx
    .select()
    .from(loan)
    .where(and(eq(loan.id, loanId), eq(loan.libraryId, actor.libraryId)))
    .for("update");
  if (!l) throw new DomainError("not_found");
  assertCanSee(actor, l.memberId);
  if (l.returnedAt) throw new DomainError("already_returned");
  return l;
}

/**
 * Return (spec §5): close the loan, charge any fine with a snapshot of the rule, then hand the copy to
 * the oldest waiting hold (ready until the hold-shelf period ends) or put it back on the shelf.
 * Staff only: a return is recorded when the book is in hand at the desk, never from a member's phone.
 */
export async function returnLoan(
  db: Db,
  actor: Actor,
  input: { loanId: string; now?: Date | undefined },
): Promise<ReturnResult> {
  requireStaff(actor);
  const now = input.now ?? new Date();
  const result = await inTransaction(db, async (tx) => {
    const l = await lockActiveLoan(tx, actor, input.loanId);
    const [c] = await tx
      .select()
      .from(copy)
      .where(eq(copy.id, l.copyId))
      .for("update");
    if (!c) throw new Error("loan without copy");
    const lib = await loadLibrary(tx, actor.libraryId);
    const calendar: Calendar = await loadCalendar(tx, lib.id, lib.timezone);

    await tx.update(loan).set({ returnedAt: now }).where(eq(loan.id, l.id));

    let charged: ReturnResult["fine"] = null;
    if (l.memberId) {
      const [borrower] = await tx
        .select()
        .from(member)
        .where(eq(member.id, l.memberId));
      if (borrower) {
        const p = await policyFor(tx, lib.id, borrower.memberType);
        const f = computeFine(
          calendar,
          p,
          localDate(l.dueAt, lib.timezone),
          localDate(now, lib.timezone),
        );
        if (f.amountPaise > 0) {
          const [row] = await tx
            .insert(fine)
            .values({
              libraryId: lib.id,
              loanId: l.id,
              memberId: borrower.id,
              amountPaise: f.amountPaise,
              rule: f.rule,
              createdAt: now,
            })
            .returning({ id: fine.id });
          if (row) charged = { id: row.id, amountPaise: f.amountPaise };
        }
        if (borrower.historyOptIn) {
          await tx.insert(readingLog).values({
            libraryId: lib.id,
            memberId: borrower.id,
            editionId: c.editionId,
            workId: (
              await tx
                .select({ w: edition.workId })
                .from(edition)
                .where(eq(edition.id, c.editionId))
            )[0]?.w as string,
            borrowedAt: l.issuedAt,
            returnedAt: now,
          });
        }
      }
    }

    let handedToHold: ReturnResult["handedToHold"] = null;
    if (c.status === "on_loan") {
      const next = await passCopyOn(tx, lib, calendar, c.id, c.editionId, now);
      if (next)
        handedToHold = { holdId: next.holdId, readyUntil: next.readyUntil };
    }
    await audit(tx, actor, "loan.return", "loan", l.id, {
      copyId: c.id,
      finePaise: charged?.amountPaise ?? 0,
      handedToHold: handedToHold?.holdId ?? null,
    });
    return { fine: charged, handedToHold };
  });
  return {
    loan: await loanView(db, actor.libraryId, input.loanId, now),
    ...result,
  };
}

/** Renewal (spec §5): only under the renewal limit, not overdue, and only if nobody is waiting. */
export async function renewLoan(
  db: Db,
  actor: Actor,
  input: { loanId: string; now?: Date | undefined },
): Promise<LoanView> {
  const now = input.now ?? new Date();
  await inTransaction(db, async (tx) => {
    const l = await lockActiveLoan(tx, actor, input.loanId);
    if (!l.memberId) throw new DomainError("invalid_state");
    const [borrower] = await tx
      .select()
      .from(member)
      .where(eq(member.id, l.memberId));
    if (!borrower) throw new DomainError("invalid_state");
    const [c] = await tx
      .select({ editionId: copy.editionId })
      .from(copy)
      .where(eq(copy.id, l.copyId));
    const [waiting] = await tx
      .select({ n: count() })
      .from(hold)
      .where(
        and(
          eq(hold.editionId, c?.editionId as string),
          eq(hold.status, "waiting"),
        ),
      );
    const p = await policyFor(tx, actor.libraryId, borrower.memberType);
    const blocker = renewalBlocker({
      policy: p,
      renewals: l.renewals,
      overdue: now > l.dueAt,
      waitingHolds: waiting?.n ?? 0,
    });
    if (blocker) throw new DomainError(blocker);
    const lib = await loadLibrary(tx, actor.libraryId);
    const calendar = await loadCalendar(tx, lib.id, lib.timezone);
    const due = dueDateFor(calendar, localDate(now, lib.timezone), p.loanDays);
    const dueAt = endOfLocalDay(due, lib.timezone);
    await tx
      .update(loan)
      .set({
        // biome-ignore lint/complexity/useMathMinMax: these are Dates; Math.max would return a number
        dueAt: dueAt > l.dueAt ? dueAt : l.dueAt,
        renewals: l.renewals + 1,
      })
      .where(eq(loan.id, l.id));
    await audit(tx, actor, "loan.renew", "loan", l.id, {
      renewals: l.renewals + 1,
      dueDate: due,
    });
  });
  return loanView(db, actor.libraryId, input.loanId, now);
}

export async function getLoan(
  db: Db,
  actor: Actor,
  loanId: string,
  now = new Date(),
): Promise<LoanView> {
  if (!UUID.test(loanId)) throw new DomainError("not_found");
  const [l] = await db
    .select({ memberId: loan.memberId })
    .from(loan)
    .where(and(eq(loan.id, loanId), eq(loan.libraryId, actor.libraryId)));
  if (!l) throw new DomainError("not_found");
  assertCanSee(actor, l.memberId);
  return loanView(db, actor.libraryId, loanId, now);
}

export interface ListLoansInput extends PageRequest {
  /** Staff only. Members always see their own loans. */
  memberId?: string | undefined;
  status?: "active" | "returned" | "overdue" | "all" | undefined;
  now?: Date | undefined;
}

export async function listLoans(
  db: Db,
  actor: Actor,
  input: ListLoansInput = {},
): Promise<Page<LoanView>> {
  const now = input.now ?? new Date();
  const limit = clampLimit(input.limit);
  const memberId =
    input.memberId === undefined && isStaff(actor)
      ? undefined
      : subjectMemberId(actor, input.memberId);
  const cursor = decodeCursor(input.cursor, ["t", "id"] as const);
  const filters = [eq(loan.libraryId, actor.libraryId)];
  if (memberId) filters.push(eq(loan.memberId, memberId));
  const status = input.status ?? "active";
  if (status === "active") filters.push(isNull(loan.returnedAt));
  if (status === "returned") filters.push(isNotNull(loan.returnedAt));
  if (status === "overdue")
    filters.push(
      isNull(loan.returnedAt),
      sql`${loan.dueAt} < ${now.toISOString()}::timestamptz`,
    );
  if (cursor) filters.push(before(loan.issuedAt, loan.id, cursor));
  const rows = await db
    .select({ id: loan.id, issuedAt: loan.issuedAt })
    .from(loan)
    .where(and(...filters))
    .orderBy(desc(loan.issuedAt), desc(loan.id))
    .limit(limit + 1);
  const page = toPage(rows, limit, (r) => ({
    t: r.issuedAt.toISOString(),
    id: r.id,
  }));
  return {
    items: await loanViews(
      db,
      actor.libraryId,
      page.items.map((r) => r.id),
      now,
    ),
    nextCursor: page.nextCursor,
  };
}

/** Staff: unlinks returned loans from members after `days` (spec §4 privacy). */
export async function unlinkReturnedLoans(
  db: Db,
  actor: Actor,
  input: { days?: number; now?: Date } = {},
): Promise<number> {
  requireStaff(actor);
  return unlinkReturnedLoansIn(db, { ...input, libraryId: actor.libraryId });
}

/** The same for a whole library, without an actor: for the daily job only. */
export async function unlinkReturnedLoansIn(
  db: Db,
  input: { libraryId: string; days?: number; now?: Date },
): Promise<number> {
  const now = input.now ?? new Date();
  const cutoff = new Date(now.getTime() - (input.days ?? 30) * 86_400_000);
  const rows = await db
    .update(loan)
    .set({ memberId: null })
    .where(
      and(
        eq(loan.libraryId, input.libraryId),
        isNotNull(loan.memberId),
        sql`${loan.returnedAt} < ${cutoff.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: loan.id });
  return rows.length;
}
