// The members register (staff): the card file, and one member's ledger of loans, holds and fines.
// A member's reading history is never shown here; the ledger says only whether they keep it.
import { copy, edition, fine, hold, loan, member } from "@kosha/db";
import { and, asc, count, eq, inArray, isNull, sql, sum } from "drizzle-orm";
import { signInState } from "./accounts";
import { type Actor, requireStaff } from "./actor";
import type { AgeBand } from "./ages";
import { type Db, loadLibrary } from "./context";
import { localDate } from "./dates";
import { DomainError } from "./errors";
import { UUID } from "./pagination";

export interface RegisterCard {
  id: string;
  displayName: string;
  cardNumber: string;
  memberType: string;
  role: string;
  since: string;
  activeLoans: number;
  overdueLoans: number;
  openHolds: number;
}

/** Staff: every member of this library, by name, with their counts. */
export async function memberRegister(
  db: Db,
  actor: Actor,
  now = new Date(),
): Promise<RegisterCard[]> {
  requireStaff(actor);
  const lib = await loadLibrary(db, actor.libraryId);
  const [people, loans, overdue, holds] = await Promise.all([
    db
      .select()
      .from(member)
      .where(eq(member.libraryId, actor.libraryId))
      .orderBy(asc(member.displayName), asc(member.cardNumber)),
    db
      .select({ id: loan.memberId, n: count() })
      .from(loan)
      .where(and(eq(loan.libraryId, actor.libraryId), isNull(loan.returnedAt)))
      .groupBy(loan.memberId),
    db
      .select({ id: loan.memberId, n: count() })
      .from(loan)
      .where(
        and(
          eq(loan.libraryId, actor.libraryId),
          isNull(loan.returnedAt),
          sql`${loan.dueAt} < ${now.toISOString()}::timestamptz`,
        ),
      )
      .groupBy(loan.memberId),
    db
      .select({ id: hold.memberId, n: count() })
      .from(hold)
      .where(
        and(
          eq(hold.libraryId, actor.libraryId),
          inArray(hold.status, ["waiting", "ready"]),
        ),
      )
      .groupBy(hold.memberId),
  ]);
  const by = (rows: { id: string | null; n: number }[]) =>
    new Map(rows.map((r) => [r.id, r.n]));
  const [L, O, H] = [by(loans), by(overdue), by(holds)];
  return people.map((m) => ({
    id: m.id,
    displayName: m.displayName,
    cardNumber: m.cardNumber,
    memberType: m.memberType,
    role: m.role,
    since: localDate(m.createdAt, lib.timezone),
    activeLoans: L.get(m.id) ?? 0,
    overdueLoans: O.get(m.id) ?? 0,
    openHolds: H.get(m.id) ?? 0,
  }));
}

export interface Ledger {
  id: string;
  displayName: string;
  cardNumber: string;
  memberType: string;
  /** Which books their account sees. */
  ageBand: AgeBand;
  /** How they can sign in. `codeExpires` is an ISO instant while a setup code is waiting. */
  signIn: {
    state: "demo" | "password" | "code" | "none";
    codeExpires: string | null;
  };
  /** Whether notices can reach them. The address itself is theirs. */
  hasEmail: boolean;
  /** Whether the member keeps reading history. The history itself is theirs alone. */
  keepsHistory: boolean;
  loans: {
    title: string;
    accessionNo: string;
    dueDate: string;
    isOverdue: boolean;
  }[];
  holds: {
    title: string;
    status: "waiting" | "ready";
    pickupShelf: string | null;
  }[];
  openFinesPaise: number;
}

/** Staff: one member's ledger page. */
export async function memberLedger(
  db: Db,
  actor: Actor,
  memberId: string,
  now = new Date(),
): Promise<Ledger> {
  requireStaff(actor);
  if (!UUID.test(memberId)) throw new DomainError("not_found");
  const [m] = await db
    .select()
    .from(member)
    .where(and(eq(member.id, memberId), eq(member.libraryId, actor.libraryId)));
  if (!m) throw new DomainError("not_found");
  const lib = await loadLibrary(db, actor.libraryId);
  const [loans, holds, [fines]] = await Promise.all([
    db
      .select({
        title: edition.title,
        accessionNo: copy.accessionNo,
        dueAt: loan.dueAt,
      })
      .from(loan)
      .innerJoin(copy, eq(copy.id, loan.copyId))
      .innerJoin(edition, eq(edition.id, copy.editionId))
      .where(and(eq(loan.memberId, m.id), isNull(loan.returnedAt)))
      .orderBy(asc(loan.dueAt)),
    db
      .select({
        title: edition.title,
        status: hold.status,
        pickupShelf: hold.pickupShelf,
      })
      .from(hold)
      .innerJoin(edition, eq(edition.id, hold.editionId))
      .where(
        and(
          eq(hold.memberId, m.id),
          inArray(hold.status, ["waiting", "ready"]),
        ),
      )
      .orderBy(asc(hold.createdAt)),
    db
      .select({ paise: sum(fine.amountPaise) })
      .from(fine)
      .where(and(eq(fine.memberId, m.id), eq(fine.status, "open"))),
  ]);
  const signIn = await signInState(db, m, now);
  return {
    id: m.id,
    displayName: m.displayName,
    cardNumber: m.cardNumber,
    memberType: m.memberType,
    ageBand: m.ageBand,
    signIn: {
      state: signIn.state,
      codeExpires: signIn.codeExpires?.toISOString() ?? null,
    },
    hasEmail: m.emailVerifiedAt !== null,
    keepsHistory: m.historyOptIn,
    loans: loans.map((l) => ({
      title: l.title,
      accessionNo: l.accessionNo,
      dueDate: localDate(l.dueAt, lib.timezone),
      isOverdue: now > l.dueAt,
    })),
    holds: holds.map((h) => ({
      title: h.title,
      status: h.status === "ready" ? "ready" : "waiting",
      pickupShelf: h.pickupShelf,
    })),
    openFinesPaise: Number(fines?.paise ?? 0),
  };
}
