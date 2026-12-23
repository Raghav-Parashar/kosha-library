// Staff reports for the command centre: KPIs, buy-next and searched-but-not-found.
import { copy, edition, fine, hold, loan, rowsOf, searchLog } from "@kosha/db";
import { and, count, eq, gte, sql, sum } from "drizzle-orm";
import { type Actor, requireStaff } from "./actor";
import { type Db, loadLibrary } from "./context";
import { addDays, localDate, startOfLocalDay } from "./dates";

export interface Kpis {
  /** Figures from the shared demo library are demo data and must be labelled so. */
  isDemo: boolean;
  asOf: string;
  activeLoans: number;
  overdueLoans: number;
  issuedToday: number;
  returnedToday: number;
  holdsWaiting: number;
  holdsReady: number;
  openFinesCount: number;
  openFinesPaise: number;
  copies: number;
  copiesAvailable: number;
}

export async function kpis(
  db: Db,
  actor: Actor,
  now = new Date(),
): Promise<Kpis> {
  requireStaff(actor);
  const lib = await loadLibrary(db, actor.libraryId);
  const today = localDate(now, lib.timezone);
  const startOfToday = startOfLocalDay(today, lib.timezone).toISOString();
  const nowIso = now.toISOString();
  const [loans] = await db
    .select({
      active: sql<number>`count(*) filter (where ${loan.returnedAt} is null)`,
      overdue: sql<number>`count(*) filter (where ${loan.returnedAt} is null and ${loan.dueAt} < ${nowIso}::timestamptz)`,
      issuedToday: sql<number>`count(*) filter (where ${loan.issuedAt} >= ${startOfToday}::timestamptz)`,
      returnedToday: sql<number>`count(*) filter (where ${loan.returnedAt} >= ${startOfToday}::timestamptz)`,
    })
    .from(loan)
    .where(eq(loan.libraryId, lib.id));
  const [holds] = await db
    .select({
      waiting: sql<number>`count(*) filter (where ${hold.status} = 'waiting')`,
      ready: sql<number>`count(*) filter (where ${hold.status} = 'ready')`,
    })
    .from(hold)
    .where(eq(hold.libraryId, lib.id));
  const [fines] = await db
    .select({ n: count(), total: sum(fine.amountPaise) })
    .from(fine)
    .where(and(eq(fine.libraryId, lib.id), eq(fine.status, "open")));
  const [copies] = await db
    .select({
      total: sql<number>`count(*) filter (where ${copy.status} not in ('lost', 'damaged', 'withdrawn'))`,
      available: sql<number>`count(*) filter (where ${copy.status} = 'available')`,
    })
    .from(copy)
    .where(eq(copy.libraryId, lib.id));
  return {
    isDemo: lib.isDemo,
    asOf: now.toISOString(),
    activeLoans: Number(loans?.active ?? 0),
    overdueLoans: Number(loans?.overdue ?? 0),
    issuedToday: Number(loans?.issuedToday ?? 0),
    returnedToday: Number(loans?.returnedToday ?? 0),
    holdsWaiting: Number(holds?.waiting ?? 0),
    holdsReady: Number(holds?.ready ?? 0),
    openFinesCount: Number(fines?.n ?? 0),
    openFinesPaise: Number(fines?.total ?? 0),
    copies: Number(copies?.total ?? 0),
    copiesAvailable: Number(copies?.available ?? 0),
  };
}

export interface BuyNextRow {
  editionId: string;
  workId: string;
  title: string;
  authorLine: string;
  holds: number;
  copies: number;
  holdsPerCopy: number;
  /** Copies to add to bring the queue down to `targetHoldsPerCopy`. */
  suggestedCopies: number;
}

/** Editions ranked by open holds per circulating copy. */
export async function buyNext(
  db: Db,
  actor: Actor,
  input: { limit?: number; targetHoldsPerCopy?: number } = {},
): Promise<BuyNextRow[]> {
  requireStaff(actor);
  const target = input.targetHoldsPerCopy ?? 3;
  const limit = Math.min(100, Math.max(1, input.limit ?? 20));
  const rows = rowsOf<{
    edition_id: string;
    work_id: string;
    title: string;
    author_line: string;
    holds: string | number;
    copies: string | number;
  }>(
    await db.execute(sql`
      select e.id as edition_id, e.work_id, e.title, e.author_line, h.holds,
             (select count(*) from ${copy} c where c.edition_id = e.id and c.status not in ('lost', 'damaged', 'withdrawn')) as copies
      from ${edition} e
      join (select edition_id, count(*) as holds from ${hold}
            where library_id = ${actor.libraryId} and status in ('waiting', 'ready')
            group by edition_id) h on h.edition_id = e.id
      where e.library_id = ${actor.libraryId}
      order by h.holds::float / greatest(1, (select count(*) from ${copy} c where c.edition_id = e.id and c.status not in ('lost', 'damaged', 'withdrawn'))) desc,
               h.holds desc, e.title asc
      limit ${limit}
    `),
  );
  return rows.map((r) => {
    const holds = Number(r.holds);
    const copies = Number(r.copies);
    return {
      editionId: r.edition_id,
      workId: r.work_id,
      title: r.title,
      authorLine: r.author_line,
      holds,
      copies,
      holdsPerCopy: Math.round((holds / Math.max(1, copies)) * 100) / 100,
      suggestedCopies: Math.max(0, Math.ceil(holds / target) - copies),
    };
  });
}

export interface NotFoundRow {
  query: string;
  searches: number;
  lastDay: string;
}

/** Searches that found nothing in the last `days` days, most frequent first. */
export async function notFoundSearches(
  db: Db,
  actor: Actor,
  input: { days?: number; limit?: number; now?: Date } = {},
): Promise<NotFoundRow[]> {
  requireStaff(actor);
  const lib = await loadLibrary(db, actor.libraryId);
  const since = addDays(
    localDate(input.now ?? new Date(), lib.timezone),
    -(input.days ?? 30),
  );
  const rows = await db
    .select({
      query: searchLog.query,
      searches: count(),
      lastDay: sql<string>`max(${searchLog.day})::text`,
    })
    .from(searchLog)
    .where(
      and(
        eq(searchLog.libraryId, lib.id),
        eq(searchLog.resultCount, 0),
        gte(searchLog.day, since),
      ),
    )
    .groupBy(searchLog.query)
    .orderBy(sql`count(*) desc`, searchLog.query)
    .limit(Math.min(100, Math.max(1, input.limit ?? 20)));
  return rows.map((r) => ({
    query: r.query,
    searches: Number(r.searches),
    lastDay: r.lastDay,
  }));
}

export interface LoanDay {
  /** Library-local date. */
  day: string;
  issued: number;
  returned: number;
}

/** Staff: loans issued and returned on each of the last `days` library days, oldest first. */
export async function loanActivity(
  db: Db,
  actor: Actor,
  input: { days?: number; now?: Date } = {},
): Promise<{
  days: LoanDay[];
  issued: number;
  returned: number;
  isDemo: boolean;
}> {
  requireStaff(actor);
  const lib = await loadLibrary(db, actor.libraryId);
  const now = input.now ?? new Date();
  const n = Math.min(60, Math.max(1, input.days ?? 14));
  const today = localDate(now, lib.timezone);
  const first = addDays(today, -(n - 1));
  const since = startOfLocalDay(first, lib.timezone);
  const tz = lib.timezone;
  const issuedRows = rowsOf<{ day: string; n: string | number }>(
    await db.execute(sql`
      select to_char(${loan.issuedAt} at time zone ${tz}, 'YYYY-MM-DD') as day, count(*) as n
      from ${loan}
      where ${loan.libraryId} = ${actor.libraryId} and ${loan.issuedAt} >= ${since.toISOString()}::timestamptz
      group by 1`),
  );
  const returnedRows = rowsOf<{ day: string; n: string | number }>(
    await db.execute(sql`
      select to_char(${loan.returnedAt} at time zone ${tz}, 'YYYY-MM-DD') as day, count(*) as n
      from ${loan}
      where ${loan.libraryId} = ${actor.libraryId} and ${loan.returnedAt} >= ${since.toISOString()}::timestamptz
      group by 1`),
  );
  const I = new Map(issuedRows.map((r) => [r.day, Number(r.n)]));
  const R = new Map(returnedRows.map((r) => [r.day, Number(r.n)]));
  const days = Array.from({ length: n }, (_, i) => {
    const day = addDays(first, i);
    return { day, issued: I.get(day) ?? 0, returned: R.get(day) ?? 0 };
  });
  return {
    days,
    issued: days.reduce((a, d) => a + d.issued, 0),
    returned: days.reduce((a, d) => a + d.returned, 0),
    isDemo: lib.isDemo,
  };
}
