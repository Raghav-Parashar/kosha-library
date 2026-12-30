// Policies and calendar (staff): the rules as they stand, and the days the library is closed.
// Closing a day moves new due dates past it; loans already out keep the dates they were given.
import { closedDay, loan, member, policy } from "@kosha/db";
import { and, asc, count, eq, gte, isNull, sql } from "drizzle-orm";
import { type Actor, requireStaff } from "./actor";
import { audit, type Db, loadLibrary, policyFor } from "./context";
import { isLocalDate, localDate } from "./dates";
import { cleanText } from "./drafts";
import { DomainError } from "./errors";

export interface PolicyNotice {
  memberType: string;
  loanDays: number;
  maxLoans: number;
  maxRenewals: number;
  maxHolds: number;
  finePerDayPaise: number;
  graceDays: number;
  fineCapPaise: number;
  maxOpenFinesPaise: number;
  holdShelfDays: number;
}

export interface PolicyBoard {
  today: string;
  timezone: string;
  policies: PolicyNotice[];
  closed: { day: string; reason: string }[];
}

export async function policyBoard(
  db: Db,
  actor: Actor,
  now = new Date(),
): Promise<PolicyBoard> {
  requireStaff(actor);
  const lib = await loadLibrary(db, actor.libraryId);
  const [ps, days] = await Promise.all([
    db
      .select()
      .from(policy)
      .where(eq(policy.libraryId, actor.libraryId))
      .orderBy(asc(policy.memberType)),
    db
      .select({ day: closedDay.day, reason: closedDay.reason })
      .from(closedDay)
      .where(eq(closedDay.libraryId, actor.libraryId))
      .orderBy(asc(closedDay.day)),
  ]);
  return {
    today: localDate(now, lib.timezone),
    timezone: lib.timezone,
    policies: ps.map(({ id: _id, libraryId: _lib, ...p }) => p),
    closed: days,
  };
}

export interface ReaderRules {
  today: string;
  /** Closed days from today on. */
  closed: { day: string; reason: string }[];
  rules: PolicyNotice;
}

/** What any signed-in reader may know: when the library is closed, and the rules for their own card. */
export async function readerRules(
  db: Db,
  actor: Actor,
  now = new Date(),
): Promise<ReaderRules> {
  const lib = await loadLibrary(db, actor.libraryId);
  const today = localDate(now, lib.timezone);
  const [closed, [me]] = await Promise.all([
    db
      .select({ day: closedDay.day, reason: closedDay.reason })
      .from(closedDay)
      .where(
        and(
          eq(closedDay.libraryId, actor.libraryId),
          gte(closedDay.day, today),
        ),
      )
      .orderBy(asc(closedDay.day)),
    db
      .select({ memberType: member.memberType })
      .from(member)
      .where(
        and(
          eq(member.id, actor.memberId),
          eq(member.libraryId, actor.libraryId),
        ),
      ),
  ]);
  if (!me) throw new DomainError("not_found");
  const p = await policyFor(db, actor.libraryId, me.memberType);
  return {
    today,
    closed,
    rules: {
      memberType: p.memberType,
      loanDays: p.loanDays,
      maxLoans: p.maxLoans,
      maxRenewals: p.maxRenewals,
      maxHolds: p.maxHolds,
      finePerDayPaise: p.finePerDayPaise,
      graceDays: p.graceDays,
      fineCapPaise: p.fineCapPaise,
      maxOpenFinesPaise: p.maxOpenFinesPaise,
      holdShelfDays: p.holdShelfDays,
    },
  };
}

/**
 * Staff: close a day (or open it again). Only today or later can change. Returns how many loans
 * already fall due that day, which keep their dates.
 */
export async function setClosedDay(
  db: Db,
  actor: Actor,
  input: { day: string; closed: boolean; reason?: string; now?: Date },
): Promise<{
  day: string;
  closed: boolean;
  reason: string | null;
  dueThatDay: number;
}> {
  requireStaff(actor);
  if (!isLocalDate(input.day))
    throw new DomainError("validation_failed", "Give the day as YYYY-MM-DD.");
  const lib = await loadLibrary(db, actor.libraryId);
  const today = localDate(input.now ?? new Date(), lib.timezone);
  if (input.day < today)
    throw new DomainError("validation_failed", "Past days can't be changed.");
  const reason = cleanText(input.reason ?? "", 80) || "Closed";
  if (input.closed) {
    await db
      .insert(closedDay)
      .values({ libraryId: actor.libraryId, day: input.day, reason })
      .onConflictDoUpdate({
        target: [closedDay.libraryId, closedDay.day],
        set: { reason },
      });
  } else {
    await db
      .delete(closedDay)
      .where(
        and(
          eq(closedDay.libraryId, actor.libraryId),
          eq(closedDay.day, input.day),
        ),
      );
  }
  const [due] = await db
    .select({ n: count() })
    .from(loan)
    .where(
      and(
        eq(loan.libraryId, actor.libraryId),
        isNull(loan.returnedAt),
        sql`to_char(${loan.dueAt} at time zone ${lib.timezone}, 'YYYY-MM-DD') = ${input.day}`,
      ),
    );
  await audit(
    db,
    actor,
    input.closed ? "day_closed" : "day_opened",
    "closed_day",
    input.day,
    {
      reason: input.closed ? reason : null,
    },
  );
  return {
    day: input.day,
    closed: input.closed,
    reason: input.closed ? reason : null,
    dueThatDay: due?.n ?? 0,
  };
}
