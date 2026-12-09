// Everything the Home room shows, read through @kosha/core with the session's actor. Server-only.
import {
  type Actor,
  type Db,
  listHolds,
  listLoans,
  loadLibrary,
  recommendationsFor,
} from "@kosha/core";
import type { HomeData } from "@/components/home/types";

export async function loadHome(
  db: Db,
  actor: Actor,
  displayName: string,
): Promise<HomeData> {
  const now = new Date();
  const [lib, loans, holds, recs] = await Promise.all([
    loadLibrary(db, actor.libraryId),
    listLoans(db, actor, { status: "active", limit: 20, now }),
    listHolds(db, actor, { status: "open", limit: 20, now }),
    recommendationsFor(db, actor, { limit: 7, now }),
  ]);
  return {
    now: now.toISOString(),
    timezone: lib.timezone,
    libraryName: lib.name,
    firstName: displayName.split(" ")[0] ?? displayName,
    loans: loans.items
      .map((l) => ({
        id: l.id,
        title: l.edition.title,
        authorLine: l.edition.authorLine,
        accessionNo: l.copy.accessionNo,
        dueAt: l.dueAt.toISOString(),
        dueDate: l.dueDate,
        isOverdue: l.isOverdue,
        renewals: l.renewals,
        accruedFinePaise: l.accruedFinePaise,
      }))
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt)),
    holds: holds.items.map((h) => ({
      id: h.id,
      status: h.status,
      title: h.edition.title,
      authorLine: h.edition.authorLine,
      pickupShelf: h.pickupShelf,
      readyUntil: h.readyUntil?.toISOString() ?? null,
      position: h.position,
      waitDays: h.wait ? Math.round(h.wait.days) : null,
      waitIsDemo: h.wait?.isDemo ?? false,
    })),
    recommendations:
      recs.kind === "because"
        ? { kind: "because", anchorTitle: recs.anchor.title, items: recs.items }
        : { kind: "popular", items: recs.items },
  };
}
