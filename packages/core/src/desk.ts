// The circulation desk's two scans: a member card and a copy barcode. Staff only, this library only.
// Checkout and return themselves stay in loans.ts (one transaction, row locks, idempotency keys).
import { copy, edition, fine, hold, loan, member } from "@kosha/db";
import { and, count, eq, inArray, isNull, sql, sum } from "drizzle-orm";
import { type Actor, requireStaff } from "./actor";
import { type Db, loadLibrary } from "./context";
import { localDate } from "./dates";
import { DomainError } from "./errors";

export interface DeskMember {
  id: string;
  displayName: string;
  cardNumber: string;
  memberType: string;
  activeLoans: number;
  overdueLoans: number;
  openHolds: number;
  openFinesPaise: number;
}

export interface DeskCopy {
  copyId: string;
  accessionNo: string;
  barcode: string;
  shelf: string;
  status: string;
  editionId: string;
  workId: string;
  title: string;
  authorLine: string;
  /** The copy's active loan; the borrower is not named here (the desk scans the card for that). */
  loan: { id: string; dueDate: string; isOverdue: boolean } | null;
}

const clean = (s: string) => s.trim().slice(0, 64);

/** Staff: the member whose card was scanned, with what the desk needs before lending. */
export async function deskMember(
  db: Db,
  actor: Actor,
  cardNumber: string,
  now = new Date(),
): Promise<DeskMember> {
  requireStaff(actor);
  const card = clean(cardNumber);
  if (!card) throw new DomainError("validation_failed", "Scan a member card");
  const [m] = await db
    .select()
    .from(member)
    .where(
      and(
        eq(member.libraryId, actor.libraryId),
        sql`upper(${member.cardNumber}) = upper(${card})`,
      ),
    );
  if (!m) throw new DomainError("not_found", "No member has that card");
  const [[loans], [overdue], [holds], [fines]] = await Promise.all([
    db
      .select({ n: count() })
      .from(loan)
      .where(and(eq(loan.memberId, m.id), isNull(loan.returnedAt))),
    db
      .select({ n: count() })
      .from(loan)
      .where(
        and(
          eq(loan.memberId, m.id),
          isNull(loan.returnedAt),
          sql`${loan.dueAt} < ${now.toISOString()}::timestamptz`,
        ),
      ),
    db
      .select({ n: count() })
      .from(hold)
      .where(
        and(
          eq(hold.memberId, m.id),
          inArray(hold.status, ["waiting", "ready"]),
        ),
      ),
    db
      .select({ paise: sum(fine.amountPaise) })
      .from(fine)
      .where(and(eq(fine.memberId, m.id), eq(fine.status, "open"))),
  ]);
  return {
    id: m.id,
    displayName: m.displayName,
    cardNumber: m.cardNumber,
    memberType: m.memberType,
    activeLoans: loans?.n ?? 0,
    overdueLoans: overdue?.n ?? 0,
    openHolds: holds?.n ?? 0,
    openFinesPaise: Number(fines?.paise ?? 0),
  };
}

/** Staff: the copy whose barcode (or accession number) was scanned, and its active loan if any. */
export async function deskCopy(
  db: Db,
  actor: Actor,
  barcode: string,
  now = new Date(),
): Promise<DeskCopy> {
  requireStaff(actor);
  const code = clean(barcode);
  if (!code) throw new DomainError("validation_failed", "Scan a copy");
  const [c] = await db
    .select({
      copyId: copy.id,
      accessionNo: copy.accessionNo,
      barcode: copy.barcode,
      shelf: copy.shelf,
      status: copy.status,
      editionId: edition.id,
      workId: edition.workId,
      title: edition.title,
      authorLine: edition.authorLine,
    })
    .from(copy)
    .innerJoin(edition, eq(edition.id, copy.editionId))
    .where(
      and(
        eq(copy.libraryId, actor.libraryId),
        sql`(upper(${copy.barcode}) = upper(${code}) or ${copy.accessionNo} = ${code})`,
      ),
    )
    .limit(1);
  if (!c) throw new DomainError("not_found", "No copy has that barcode");
  const [l] = await db
    .select({ id: loan.id, dueAt: loan.dueAt })
    .from(loan)
    .where(and(eq(loan.copyId, c.copyId), isNull(loan.returnedAt)));
  const lib = l ? await loadLibrary(db, actor.libraryId) : null;
  return {
    ...c,
    loan:
      l && lib
        ? {
            id: l.id,
            dueDate: localDate(l.dueAt, lib.timezone),
            isOverdue: now > l.dueAt,
          }
        : null,
  };
}
