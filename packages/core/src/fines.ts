// Fines: read (owner or staff), collect and waive (staff). No payment processing; staff record cash.
import { copy, edition, fine, loan } from "@kosha/db";
import { and, desc, eq } from "drizzle-orm";
import {
  type Actor,
  assertCanSee,
  isStaff,
  requireStaff,
  subjectMemberId,
} from "./actor";
import { audit, type Db, inTransaction } from "./context";
import { DomainError } from "./errors";
import {
  before,
  clampLimit,
  decodeCursor,
  type Page,
  type PageRequest,
  toPage,
  UUID,
} from "./pagination";
import type { FineRule } from "./rules";

export interface FineView {
  id: string;
  memberId: string;
  loanId: string;
  amountPaise: number;
  status: "open" | "paid" | "waived";
  reason: string | null;
  rule: FineRule;
  createdAt: Date;
  resolvedAt: Date | null;
  edition: { id: string; title: string; authorLine: string } | null;
}

const fineColumns = {
  fine,
  edition: {
    id: edition.id,
    title: edition.title,
    authorLine: edition.authorLine,
  },
};

function toView(r: {
  fine: typeof fine.$inferSelect;
  edition: FineView["edition"];
}): FineView {
  return {
    id: r.fine.id,
    memberId: r.fine.memberId,
    loanId: r.fine.loanId,
    amountPaise: r.fine.amountPaise,
    status: r.fine.status,
    reason: r.fine.reason,
    rule: r.fine.rule as FineRule,
    createdAt: r.fine.createdAt,
    resolvedAt: r.fine.resolvedAt,
    edition: r.edition,
  };
}

function finesQuery(db: Db) {
  return db
    .select(fineColumns)
    .from(fine)
    .leftJoin(loan, eq(loan.id, fine.loanId))
    .leftJoin(copy, eq(copy.id, loan.copyId))
    .leftJoin(edition, eq(edition.id, copy.editionId));
}

export async function getFine(
  db: Db,
  actor: Actor,
  fineId: string,
): Promise<FineView> {
  if (!UUID.test(fineId)) throw new DomainError("not_found");
  const [r] = await finesQuery(db).where(
    and(eq(fine.id, fineId), eq(fine.libraryId, actor.libraryId)),
  );
  if (!r) throw new DomainError("not_found");
  assertCanSee(actor, r.fine.memberId);
  return toView(r);
}

export interface ListFinesInput extends PageRequest {
  /** Staff only. Members always see their own fines. */
  memberId?: string | undefined;
  status?: "open" | "paid" | "waived" | "all" | undefined;
}

export async function listFines(
  db: Db,
  actor: Actor,
  input: ListFinesInput = {},
): Promise<Page<FineView>> {
  const limit = clampLimit(input.limit);
  const memberId =
    input.memberId === undefined && isStaff(actor)
      ? undefined
      : subjectMemberId(actor, input.memberId);
  const cursor = decodeCursor(input.cursor, ["t", "id"] as const);
  const filters = [eq(fine.libraryId, actor.libraryId)];
  if (memberId) filters.push(eq(fine.memberId, memberId));
  const status = input.status ?? "open";
  if (status !== "all") filters.push(eq(fine.status, status));
  if (cursor) filters.push(before(fine.createdAt, fine.id, cursor));
  const rows = await finesQuery(db)
    .where(and(...filters))
    .orderBy(desc(fine.createdAt), desc(fine.id))
    .limit(limit + 1);
  const page = toPage(rows, limit, (r) => ({
    t: r.fine.createdAt.toISOString(),
    id: r.fine.id,
  }));
  return { items: page.items.map(toView), nextCursor: page.nextCursor };
}

async function resolve(
  db: Db,
  actor: Actor,
  fineId: string,
  status: "paid" | "waived",
  reason: string | null,
  now: Date,
): Promise<FineView> {
  requireStaff(actor);
  if (!UUID.test(fineId)) throw new DomainError("not_found");
  await inTransaction(db, async (tx) => {
    const [f] = await tx
      .select()
      .from(fine)
      .where(and(eq(fine.id, fineId), eq(fine.libraryId, actor.libraryId)))
      .for("update");
    if (!f) throw new DomainError("not_found");
    if (f.status !== "open")
      throw new DomainError("invalid_state", `Fine is already ${f.status}`);
    await tx
      .update(fine)
      .set({ status, reason, resolvedAt: now, resolvedBy: actor.memberId })
      .where(eq(fine.id, f.id));
    await audit(
      tx,
      actor,
      status === "paid" ? "fine.collect" : "fine.waive",
      "fine",
      f.id,
      {
        amountPaise: f.amountPaise,
        ...(reason ? { reason } : {}),
      },
    );
  });
  return getFine(db, actor, fineId);
}

/** Record a cash payment of the full amount. */
export async function collectFine(
  db: Db,
  actor: Actor,
  input: { fineId: string; now?: Date | undefined },
) {
  return resolve(
    db,
    actor,
    input.fineId,
    "paid",
    null,
    input.now ?? new Date(),
  );
}

/** Waive a fine. A reason is required and kept in the audit log. */
export async function waiveFine(
  db: Db,
  actor: Actor,
  input: { fineId: string; reason: string; now?: Date | undefined },
) {
  requireStaff(actor);
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new DomainError(
      "validation_failed",
      "A reason (3–500 characters) is required to waive a fine",
    );
  }
  return resolve(
    db,
    actor,
    input.fineId,
    "waived",
    reason,
    input.now ?? new Date(),
  );
}
