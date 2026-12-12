// The Command centre's figures, read through @kosha/core as a staff actor. Server-only.
import {
  type Actor,
  buyNext,
  type Db,
  editionsOnOrder,
  kpis,
  loadLibrary,
  notFoundSearches,
} from "@kosha/core";
import type { DeskData } from "@/components/desk/types";

const NOT_FOUND_DAYS = 30;

export async function loadDesk(
  db: Db,
  actor: Actor,
  displayName: string,
  now: Date = new Date(),
): Promise<DeskData> {
  const [lib, k, buy, onOrder, missing] = await Promise.all([
    loadLibrary(db, actor.libraryId),
    kpis(db, actor, now),
    buyNext(db, actor, { limit: 5 }),
    editionsOnOrder(db, actor),
    notFoundSearches(db, actor, { days: NOT_FOUND_DAYS, limit: 5, now }),
  ]);
  return {
    now: now.toISOString(),
    timezone: lib.timezone,
    firstName: displayName.split(" ")[0] ?? displayName,
    libraryName: lib.name,
    isDemo: k.isDemo,
    kpis: [
      { label: "On loan", value: k.activeLoans, tone: "plain" },
      { label: "Overdue", value: k.overdueLoans, tone: "overdue" },
      { label: "Holds waiting", value: k.holdsWaiting, tone: "plain" },
      { label: "Pickups ready", value: k.holdsReady, tone: "waiting" },
    ],
    buyNext: buy.map((r) => ({ ...r, onOrder: onOrder.has(r.editionId) })),
    notFound: missing.map((m) => ({ query: m.query, searches: m.searches })),
    notFoundDays: NOT_FOUND_DAYS,
  };
}
