// Holds: place, cancel, list, lazy expiry, and handing a returned copy to the next person waiting.
import {
  copy,
  edition,
  hold,
  type library,
  loan,
  member,
  notification,
} from "@kosha/db";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { type Actor, assertCanSee, isStaff, subjectMemberId } from "./actor";
import { readerBand, suits } from "./ages";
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
  daysBetween,
  dueDateFor,
  endOfLocalDay,
  localDate,
} from "./dates";
import { DomainError, isUniqueViolation } from "./errors";
import {
  before,
  clampLimit,
  decodeCursor,
  type Page,
  type PageRequest,
  toPage,
} from "./pagination";
import {
  holdBlocker,
  medianDays,
  predictWait,
  type WaitEstimate,
} from "./rules";

type Library = typeof library.$inferSelect;

const OPEN_HOLD = ["waiting", "ready"] as const;
const NOT_CIRCULATING = ["lost", "damaged", "withdrawn"] as const;

export interface HoldView {
  id: string;
  memberId: string;
  editionId: string;
  status: (typeof hold.$inferSelect)["status"];
  createdAt: Date;
  readyAt: Date | null;
  readyUntil: Date | null;
  pickupShelf: string | null;
  copyId: string | null;
  edition: {
    id: string;
    workId: string;
    title: string;
    authorLine: string;
    coverId: number | null;
  };
  /** 1-based place in the queue while waiting. */
  position: number | null;
  /** Estimate only; `isDemo` marks figures from the shared demo library. */
  wait: (WaitEstimate & { isDemo: boolean }) | null;
}

/**
 * Hands a copy that just became free to the oldest waiting hold on its edition (status `ready`,
 * set aside until `ready_until`), or marks it available. The caller must hold the copy's row lock.
 */
export async function passCopyOn(
  tx: Db,
  lib: Library,
  calendar: Calendar,
  copyId: string,
  editionId: string,
  now: Date,
): Promise<{ holdId: string; memberId: string; readyUntil: Date } | null> {
  const [next] = await tx
    .select({
      id: hold.id,
      memberId: hold.memberId,
      memberType: member.memberType,
    })
    .from(hold)
    .innerJoin(member, eq(member.id, hold.memberId))
    .where(
      and(
        eq(hold.libraryId, lib.id),
        eq(hold.editionId, editionId),
        eq(hold.status, "waiting"),
      ),
    )
    .orderBy(asc(hold.createdAt), asc(hold.id))
    .limit(1)
    .for("update", { of: hold });
  if (!next) {
    await tx
      .update(copy)
      .set({ status: "available" })
      .where(eq(copy.id, copyId));
    return null;
  }
  const p = await policyFor(tx, lib.id, next.memberType);
  const readyUntil = endOfLocalDay(
    dueDateFor(calendar, localDate(now, lib.timezone), p.holdShelfDays),
    lib.timezone,
  );
  await tx
    .update(hold)
    .set({
      status: "ready",
      copyId,
      readyAt: now,
      readyUntil,
      pickupShelf: lib.pickupShelf,
    })
    .where(eq(hold.id, next.id));
  await tx
    .update(copy)
    .set({ status: "on_hold_shelf" })
    .where(eq(copy.id, copyId));
  await tx.insert(notification).values({
    libraryId: lib.id,
    memberId: next.memberId,
    kind: "hold_ready",
    payload: {
      holdId: next.id,
      editionId,
      readyUntil: readyUntil.toISOString(),
      pickupShelf: lib.pickupShelf,
    },
  });
  return { holdId: next.id, memberId: next.memberId, readyUntil };
}

/**
 * Lazy expiry: ready holds past `ready_until` become `expired` and their copy passes to the next
 * person waiting. Runs on reads and checkouts, and from the daily sweep. Returns how many expired.
 */
export async function expireReadyHolds(
  db: Db,
  opts: {
    libraryId: string;
    now?: Date;
    editionIds?: string[];
    copyId?: string;
  },
): Promise<number> {
  const now = opts.now ?? new Date();
  const filters = [
    eq(hold.libraryId, opts.libraryId),
    eq(hold.status, "ready"),
    lt(hold.readyUntil, now),
  ];
  if (opts.editionIds) {
    if (opts.editionIds.length === 0) return 0;
    filters.push(inArray(hold.editionId, opts.editionIds));
  }
  if (opts.copyId) filters.push(eq(hold.copyId, opts.copyId));
  const due = await db
    .select({ id: hold.id, copyId: hold.copyId })
    .from(hold)
    .where(and(...filters));
  if (due.length === 0) return 0;

  const lib = await loadLibrary(db, opts.libraryId);
  const calendar = await loadCalendar(db, lib.id, lib.timezone);
  let expired = 0;
  for (const h of due) {
    await inTransaction(db, async (tx) => {
      // Lock order everywhere: member → copy → hold.
      const [c] = h.copyId
        ? await tx
            .select()
            .from(copy)
            .where(eq(copy.id, h.copyId))
            .for("update")
        : [];
      const [cur] = await tx
        .select()
        .from(hold)
        .where(eq(hold.id, h.id))
        .for("update");
      if (cur?.status !== "ready" || !cur.readyUntil || cur.readyUntil >= now)
        return;
      await tx
        .update(hold)
        .set({ status: "expired", closedAt: now })
        .where(eq(hold.id, cur.id));
      if (c && c.status === "on_hold_shelf")
        await passCopyOn(tx, lib, calendar, c.id, c.editionId, now);
      expired++;
    });
  }
  return expired;
}

export interface PlaceHoldInput {
  editionId: string;
  /** Staff only: place the hold for another member. */
  memberId?: string | undefined;
  now?: Date | undefined;
}

export async function placeHold(
  db: Db,
  actor: Actor,
  input: PlaceHoldInput,
): Promise<HoldView> {
  const memberId = subjectMemberId(actor, input.memberId);
  const now = input.now ?? new Date();
  const id = await inTransaction(db, async (tx) => {
    const [m] = await tx
      .select()
      .from(member)
      .where(
        and(eq(member.id, memberId), eq(member.libraryId, actor.libraryId)),
      )
      .for("update");
    if (!m) throw new DomainError("not_found", "Member not found");
    const [e] = await tx
      .select({ id: edition.id })
      .from(edition)
      .where(
        and(
          eq(edition.id, input.editionId),
          eq(edition.libraryId, actor.libraryId),
          // By who is asking: a librarian may hold any book for a young reader.
          suits(readerBand(actor)),
        ),
      );
    if (!e) throw new DomainError("not_found", "Edition not found");

    const p = await policyFor(tx, actor.libraryId, m.memberType);
    const [open] = await tx
      .select({
        n: count(),
        onEdition: sql<number>`count(*) filter (where ${hold.editionId} = ${e.id})`,
      })
      .from(hold)
      .where(
        and(eq(hold.memberId, m.id), inArray(hold.status, [...OPEN_HOLD])),
      );
    const [onLoan] = await tx
      .select({ n: count() })
      .from(loan)
      .innerJoin(copy, eq(copy.id, loan.copyId))
      .where(
        and(
          eq(loan.memberId, m.id),
          isNull(loan.returnedAt),
          eq(copy.editionId, e.id),
        ),
      );
    const blocker = holdBlocker({
      policy: p,
      openHolds: open?.n ?? 0,
      hasOpenHoldOnEdition: Number(open?.onEdition ?? 0) > 0,
      hasActiveLoanOfEdition: (onLoan?.n ?? 0) > 0,
    });
    if (blocker) throw new DomainError(blocker);

    let created: typeof hold.$inferSelect | undefined;
    try {
      [created] = await tx
        .insert(hold)
        .values({
          libraryId: actor.libraryId,
          memberId: m.id,
          editionId: e.id,
          createdAt: now,
        })
        .returning();
    } catch (err) {
      if (isUniqueViolation(err)) throw new DomainError("hold_exists");
      throw err;
    }
    if (!created) throw new Error("hold insert returned nothing");

    // A copy on the shelf goes straight to the hold shelf for this member.
    const [free] = await tx
      .select({ id: copy.id })
      .from(copy)
      .where(and(eq(copy.editionId, e.id), eq(copy.status, "available")))
      .orderBy(asc(copy.accessionNo))
      .limit(1)
      .for("update", { skipLocked: true });
    if (free) {
      const lib = await loadLibrary(tx, actor.libraryId);
      await passCopyOn(
        tx,
        lib,
        await loadCalendar(tx, lib.id, lib.timezone),
        free.id,
        e.id,
        now,
      );
    }
    await audit(tx, actor, "hold.place", "hold", created.id, {
      editionId: e.id,
      memberId: m.id,
    });
    return created.id;
  });
  return getHold(db, actor, id, { now, skipExpiry: true });
}

export async function cancelHold(
  db: Db,
  actor: Actor,
  input: { holdId: string; now?: Date },
): Promise<HoldView> {
  const now = input.now ?? new Date();
  await inTransaction(db, async (tx) => {
    const [peek] = await tx
      .select()
      .from(hold)
      .where(
        and(eq(hold.id, input.holdId), eq(hold.libraryId, actor.libraryId)),
      );
    if (!peek) throw new DomainError("not_found");
    assertCanSee(actor, peek.memberId);
    const [c] = peek.copyId
      ? await tx
          .select()
          .from(copy)
          .where(eq(copy.id, peek.copyId))
          .for("update")
      : [];
    const [h] = await tx
      .select()
      .from(hold)
      .where(eq(hold.id, peek.id))
      .for("update");
    if (!h || (h.status !== "waiting" && h.status !== "ready")) {
      throw new DomainError(
        "invalid_state",
        "Only waiting or ready holds can be cancelled",
      );
    }
    await tx
      .update(hold)
      .set({ status: "cancelled", closedAt: now })
      .where(eq(hold.id, h.id));
    if (h.status === "ready" && c && c.status === "on_hold_shelf") {
      const lib = await loadLibrary(tx, actor.libraryId);
      await passCopyOn(
        tx,
        lib,
        await loadCalendar(tx, lib.id, lib.timezone),
        c.id,
        c.editionId,
        now,
      );
    }
    await audit(tx, actor, "hold.cancel", "hold", h.id, {
      wasStatus: h.status,
    });
  });
  return getHold(db, actor, input.holdId, { now, skipExpiry: true });
}

/** Predicted wait for someone at `position` in the queue for `editionId`. */
export async function waitForEdition(
  db: Db,
  lib: Library,
  editionId: string,
  position: number,
  now: Date,
  /** Copies not bought yet: "what if" for the order slip. They count as free after one median loan. */
  extraCopies = 0,
): Promise<(WaitEstimate & { isDemo: boolean }) | null> {
  const copies = await db
    .select({ id: copy.id, status: copy.status })
    .from(copy)
    .where(
      and(
        eq(copy.editionId, editionId),
        notInArray(copy.status, [...NOT_CIRCULATING]),
      ),
    );
  const active = await db
    .select({ dueAt: loan.dueAt })
    .from(loan)
    .innerJoin(copy, eq(copy.id, loan.copyId))
    .where(and(eq(copy.editionId, editionId), isNull(loan.returnedAt)));
  const history = await db
    .select({ issuedAt: loan.issuedAt, returnedAt: loan.returnedAt })
    .from(loan)
    .innerJoin(copy, eq(copy.id, loan.copyId))
    .where(
      and(eq(copy.editionId, editionId), sql`${loan.returnedAt} is not null`),
    )
    .orderBy(desc(loan.returnedAt))
    .limit(50);
  const student = await policyFor(db, lib.id, "student").catch(() => null);
  const today = localDate(now, lib.timezone);
  const estimate = predictWait({
    position,
    copies: copies.length + extraCopies,
    daysLeftOnLoans: active.map((l) =>
      daysBetween(today, localDate(l.dueAt, lib.timezone)),
    ),
    medianLoanDays: medianDays(
      history.flatMap((h) =>
        h.returnedAt
          ? [
              daysBetween(
                localDate(h.issuedAt, lib.timezone),
                localDate(h.returnedAt, lib.timezone),
              ),
            ]
          : [],
      ),
      student?.loanDays ?? 14,
    ),
  });
  return estimate ? { ...estimate, isDemo: lib.isDemo } : null;
}

async function toViews(
  db: Db,
  rows: (typeof hold.$inferSelect)[],
  now: Date,
): Promise<HoldView[]> {
  if (rows.length === 0) return [];
  const lib = await loadLibrary(db, rows[0]?.libraryId as string);
  const editions = await db
    .select({
      id: edition.id,
      workId: edition.workId,
      title: edition.title,
      authorLine: edition.authorLine,
      coverId: edition.coverId,
    })
    .from(edition)
    .where(
      inArray(
        edition.id,
        rows.map((r) => r.editionId),
      ),
    );
  const byId = new Map(editions.map((e) => [e.id, e]));
  const out: HoldView[] = [];
  for (const h of rows) {
    let position: number | null = null;
    let wait: HoldView["wait"] = null;
    if (h.status === "waiting") {
      const [ahead] = await db
        .select({ n: count() })
        .from(hold)
        .where(
          and(
            eq(hold.editionId, h.editionId),
            eq(hold.status, "waiting"),
            or(
              lt(hold.createdAt, h.createdAt),
              and(eq(hold.createdAt, h.createdAt), lt(hold.id, h.id)),
            ),
          ),
        );
      position = (ahead?.n ?? 0) + 1;
      wait = await waitForEdition(db, lib, h.editionId, position, now);
    }
    const e = byId.get(h.editionId);
    if (!e) continue;
    out.push({
      id: h.id,
      memberId: h.memberId,
      editionId: h.editionId,
      status: h.status,
      createdAt: h.createdAt,
      readyAt: h.readyAt,
      readyUntil: h.readyUntil,
      pickupShelf: h.pickupShelf,
      copyId: h.copyId,
      edition: e,
      position,
      wait,
    });
  }
  return out;
}

export async function getHold(
  db: Db,
  actor: Actor,
  holdId: string,
  opts: { now?: Date; skipExpiry?: boolean } = {},
): Promise<HoldView> {
  const now = opts.now ?? new Date();
  const [peek] = await db
    .select({ memberId: hold.memberId, editionId: hold.editionId })
    .from(hold)
    .where(and(eq(hold.id, holdId), eq(hold.libraryId, actor.libraryId)));
  if (!peek) throw new DomainError("not_found");
  assertCanSee(actor, peek.memberId);
  if (!opts.skipExpiry)
    await expireReadyHolds(db, {
      libraryId: actor.libraryId,
      now,
      editionIds: [peek.editionId],
    });
  const [h] = await db.select().from(hold).where(eq(hold.id, holdId));
  const [view] = h ? await toViews(db, [h], now) : [];
  if (!view) throw new DomainError("not_found");
  return view;
}

export interface ListHoldsInput extends PageRequest {
  /** Staff only. Members always see their own. */
  memberId?: string | undefined;
  /** "open" = waiting or ready. */
  status?: "open" | "closed" | "all" | undefined;
  now?: Date | undefined;
}

export async function listHolds(
  db: Db,
  actor: Actor,
  input: ListHoldsInput = {},
): Promise<Page<HoldView>> {
  const now = input.now ?? new Date();
  const limit = clampLimit(input.limit);
  const memberId =
    input.memberId === undefined && isStaff(actor)
      ? undefined
      : subjectMemberId(actor, input.memberId);
  await expireReadyHolds(db, { libraryId: actor.libraryId, now });
  const cursor = decodeCursor(input.cursor, ["t", "id"] as const);
  const filters = [eq(hold.libraryId, actor.libraryId)];
  if (memberId) filters.push(eq(hold.memberId, memberId));
  const status = input.status ?? "open";
  if (status === "open") filters.push(inArray(hold.status, [...OPEN_HOLD]));
  if (status === "closed")
    filters.push(notInArray(hold.status, [...OPEN_HOLD]));
  if (cursor) filters.push(before(hold.createdAt, hold.id, cursor));
  const rows = await db
    .select()
    .from(hold)
    .where(and(...filters))
    .orderBy(desc(hold.createdAt), desc(hold.id))
    .limit(limit + 1);
  const page = toPage(rows, limit, (h) => ({
    t: h.createdAt.toISOString(),
    id: h.id,
  }));
  return {
    items: await toViews(db, page.items, now),
    nextCursor: page.nextCursor,
  };
}
