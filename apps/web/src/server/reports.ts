// Reports and buy-next page data (staff only), read through core. Every figure carries its source.
import {
  type Actor,
  buyNext,
  type Db,
  editionsOnOrder,
  loadLibrary,
  loanActivity,
  notFoundSearches,
  type OrderForecast,
  orderForecast,
} from "@kosha/core";

export interface ReportsData {
  now: string;
  timezone: string;
  isDemo: boolean;
  buy: {
    editionId: string;
    workId: string;
    title: string;
    holds: number;
    copies: number;
    holdsPerCopy: number;
    suggestedCopies: number;
    onOrder: boolean;
  }[];
  forecast: (OrderForecast & { title: string }) | null;
  activity: {
    days: { day: string; issued: number; returned: number }[];
    issued: number;
    returned: number;
  };
  misses: { query: string; searches: number }[];
  missDays: number;
}

export async function loadReports(
  db: Db,
  actor: Actor,
  now = new Date(),
): Promise<ReportsData> {
  const [lib, rows, onOrder, activity, misses] = await Promise.all([
    loadLibrary(db, actor.libraryId),
    buyNext(db, actor, { limit: 5 }),
    editionsOnOrder(db, actor),
    loanActivity(db, actor, { days: 14, now }),
    notFoundSearches(db, actor, { days: 30, limit: 6, now }),
  ]);
  const buy = rows.map((r) => ({ ...r, onOrder: onOrder.has(r.editionId) }));
  const top = buy.find((r) => r.suggestedCopies > 0 && !r.onOrder);
  const forecast = top
    ? {
        ...(await orderForecast(db, actor, {
          editionId: top.editionId,
          extra: top.suggestedCopies,
          now,
        })),
        title: top.title,
      }
    : null;
  return {
    now: now.toISOString(),
    timezone: lib.timezone,
    isDemo: lib.isDemo,
    buy,
    forecast,
    activity,
    misses: misses.map((m) => ({ query: m.query, searches: m.searches })),
    missDays: 30,
  };
}
