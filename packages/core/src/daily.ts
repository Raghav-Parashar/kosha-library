// The daily job (spec §4–5): expire ready holds, queue overdue notices, unlink old returned loans and
// send what waits in the outbox. It acts for the library, not for a person, so it takes a library id
// instead of an Actor: only the cron route, behind its secret, may call it.
import {
  copy,
  edition,
  hold,
  loan,
  member,
  notification,
  rowsOf,
  user,
} from "@kosha/db";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { type Db, loadLibrary } from "./context";
import { expireReadyHolds } from "./holds";
import { unlinkReturnedLoansIn } from "./loans";

export interface Message {
  /** The outbox row's id. Senders pass it on as an idempotency key, so a retry can't send twice. */
  id: string;
  to: string;
  subject: string;
  text: string;
}
export type Sender = (message: Message) => Promise<void>;

/** Why a notice will never be sent. */
export type SkipReason = "demo" | "no_email" | "stale";

export interface DailyResult {
  holdsExpired: number;
  overdueQueued: number;
  loansUnlinked: number;
}

/** One notice per loan and due date: a renewed loan that runs late again gets a new one. */
export async function queueOverdueNotices(
  db: Db,
  input: { libraryId: string; now: Date },
): Promise<number> {
  const now = input.now.toISOString();
  const rows = rowsOf(
    await db.execute(sql`
      insert into notification (library_id, member_id, kind, payload)
      select l.library_id, l.member_id, 'overdue',
             jsonb_build_object('loanId', l.id, 'dueEpoch', extract(epoch from l.due_at)::bigint)
      from loan l
      where l.library_id = ${input.libraryId}
        and l.member_id is not null
        and l.returned_at is null
        and l.due_at < ${now}::timestamptz
        and not exists (
          select 1 from notification n
          where n.library_id = l.library_id
            and n.member_id = l.member_id
            and n.kind = 'overdue'
            and n.payload->>'loanId' = l.id::text
            and n.payload->>'dueEpoch' = extract(epoch from l.due_at)::bigint::text)
      returning id
    `),
  );
  return rows.length;
}

export async function runDaily(
  db: Db,
  input: { libraryId: string; now: Date },
): Promise<DailyResult> {
  return {
    holdsExpired: await expireReadyHolds(db, input),
    overdueQueued: await queueOverdueNotices(db, input),
    loansUnlinked: await unlinkReturnedLoansIn(db, input),
  };
}

const dayWords = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(at);

type Draft = { skip: SkipReason } | { subject: string; text: string };

/** The words of one notice, from the records as they stand now; `stale` when it no longer applies. */
async function compose(
  db: Db,
  lib: { id: string; name: string; timezone: string },
  n: typeof notification.$inferSelect,
  now: Date,
): Promise<Draft> {
  const p = n.payload as { holdId?: string; loanId?: string };
  if (n.kind === "hold_ready" && p.holdId) {
    const [h] = await db
      .select({
        status: hold.status,
        until: hold.readyUntil,
        shelf: hold.pickupShelf,
        title: edition.title,
      })
      .from(hold)
      .innerJoin(edition, eq(edition.id, hold.editionId))
      .where(
        and(
          eq(hold.id, p.holdId),
          eq(hold.libraryId, lib.id),
          eq(hold.memberId, n.memberId),
        ),
      );
    if (h?.status !== "ready" || !h.until || h.until < now)
      return { skip: "stale" };
    return {
      subject: `Ready to collect: ${h.title}`,
      text: `${h.title} is waiting for you at ${lib.name}${h.shelf ? `, shelf ${h.shelf}` : ""}.\n\nPlease collect it by ${dayWords(h.until, lib.timezone)}. After that it goes to the next reader.`,
    };
  }
  if (n.kind === "overdue" && p.loanId) {
    const [l] = await db
      .select({
        dueAt: loan.dueAt,
        returnedAt: loan.returnedAt,
        title: edition.title,
      })
      .from(loan)
      .innerJoin(copy, eq(copy.id, loan.copyId))
      .innerJoin(edition, eq(edition.id, copy.editionId))
      .where(
        and(
          eq(loan.id, p.loanId),
          eq(loan.libraryId, lib.id),
          eq(loan.memberId, n.memberId),
        ),
      );
    if (!l || l.returnedAt || l.dueAt >= now) return { skip: "stale" };
    return {
      subject: `Overdue: ${l.title}`,
      text: `${l.title} was due back at ${lib.name} on ${dayWords(l.dueAt, lib.timezone)}.\n\nPlease return it, or renew it from My shelf if nobody is waiting.`,
    };
  }
  return { skip: "stale" };
}

/**
 * Sends waiting notices, oldest first. A failed send stays in the outbox for the next run. Demo
 * personas, unverified addresses and notices that no longer apply are marked and never sent.
 */
export async function deliverNotifications(
  db: Db,
  input: { libraryId: string; now: Date; send: Sender; limit?: number },
): Promise<{ sent: number; skipped: number; failed: number }> {
  const lib = await loadLibrary(db, input.libraryId);
  const waiting = await db
    .select({
      n: notification,
      persona: member.demoPersona,
      memberEmail: member.email,
      memberVerifiedAt: member.emailVerifiedAt,
      userEmail: user.email,
      userVerified: user.emailVerified,
    })
    .from(notification)
    .innerJoin(member, eq(member.id, notification.memberId))
    .leftJoin(user, eq(user.id, member.userId))
    .where(
      and(
        eq(notification.libraryId, lib.id),
        isNull(notification.sentAt),
        isNull(notification.skippedReason),
      ),
    )
    .orderBy(asc(notification.createdAt), asc(notification.id))
    .limit(input.limit ?? 50);

  const out = { sent: 0, skipped: 0, failed: 0 };
  for (const { n, persona, userEmail, userVerified, ...own } of waiting) {
    // The address the member confirmed themself; else one Better Auth verified (none, so far).
    const mine = own.memberVerifiedAt ? own.memberEmail : null;
    const email = mine ?? userEmail;
    const verified = mine ? true : userVerified;
    const draft: Draft = persona
      ? { skip: "demo" }
      : !email || !verified
        ? { skip: "no_email" }
        : await compose(db, lib, n, input.now);
    const row = eq(notification.id, n.id);
    if ("skip" in draft) {
      await db
        .update(notification)
        .set({ skippedReason: draft.skip })
        .where(row);
      out.skipped++;
      continue;
    }
    try {
      await input.send({ id: n.id, to: email as string, ...draft });
    } catch {
      out.failed++;
      continue;
    }
    await db.update(notification).set({ sentAt: input.now }).where(row);
    out.sent++;
  }
  return out;
}
