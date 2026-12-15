// Everything My shelf shows, read through @kosha/core as the session's actor: their own loans,
// holds and (if they keep it) reading log. Server-only. Staff see their own shelf, never a member's.
import {
  type Actor,
  type Db,
  listHolds,
  listLoans,
  loadLibrary,
  readingLogFor,
} from "@kosha/core";
import { localDate } from "@/components/home/format";
import type { ShelfData } from "@/components/shelf/types";

export async function loadShelf(
  db: Db,
  actor: Actor,
  displayName: string,
  now: Date = new Date(),
): Promise<ShelfData> {
  const [lib, loans, holds, log] = await Promise.all([
    loadLibrary(db, actor.libraryId),
    listLoans(db, actor, {
      status: "active",
      memberId: actor.memberId,
      limit: 50,
      now,
    }),
    listHolds(db, actor, {
      status: "open",
      memberId: actor.memberId,
      limit: 50,
      now,
    }),
    readingLogFor(db, actor, { limit: 30 }),
  ]);
  const tz = lib.timezone;
  return {
    now: now.toISOString(),
    timezone: tz,
    firstName: displayName.split(" ")[0] ?? displayName,
    loans: loans.items
      .map((l) => ({
        id: l.id,
        workId: l.edition.workId,
        title: l.edition.title,
        authorLine: l.edition.authorLine,
        accessionNo: l.copy.accessionNo,
        dueDate: l.dueDate,
        isOverdue: l.isOverdue,
        renewals: l.renewals,
      }))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    holds: holds.items
      .filter((h) => h.status === "waiting" || h.status === "ready")
      .map((h) => ({
        id: h.id,
        workId: h.edition.workId,
        title: h.edition.title,
        authorLine: h.edition.authorLine,
        status:
          h.status === "ready" ? ("ready" as const) : ("waiting" as const),
        position: h.position,
        wait: h.wait
          ? {
              lowDays: h.wait.lowDays,
              highDays: h.wait.highDays,
              isDemo: h.wait.isDemo,
            }
          : null,
        readyUntil: h.readyUntil?.toISOString() ?? null,
        pickupShelf: h.pickupShelf,
      }))
      // Ready holds ride on top, then the queue in order.
      .sort(
        (a, b) =>
          Number(b.status === "ready") - Number(a.status === "ready") ||
          (a.position ?? 0) - (b.position ?? 0),
      ),
    history: {
      optedIn: log.optedIn,
      items: log.items.map((e) => ({
        workId: e.workId,
        title: e.title,
        authorLine: e.authorLine,
        borrowed: localDate(e.borrowedAt.toISOString(), tz),
        returned: localDate(e.returnedAt.toISOString(), tz),
      })),
    },
  };
}
