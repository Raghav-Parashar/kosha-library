// Borrowed-together scores (`work_sim`, spec §4): which books the same people borrow. Counted from
// loans still linked to a member, never from the reading log, which members are told only they see.
// A pair counts only when enough different people borrowed both, so it can't give one person away.
import { type DiscoveryDb, rowsOf, work, workSim } from "@kosha/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./context";

/** Fewer people than this and a pair says something about somebody. */
export const MIN_READERS = 3;
const PER_WORK = 20;
const BATCH = 1000;

export interface TogetherScore {
  workId: string;
  otherWorkId: string;
  /** People who borrowed both, over the geometric mean of each book's readers: 0 to 1. */
  score: number;
}

/** Acts for the library, like the rest of the daily job: only the cron route may call it. */
export async function borrowedTogether(
  db: Db,
  libraryId: string,
): Promise<TogetherScore[]> {
  const rows = rowsOf(
    await db.execute(sql`
      with borrowed as (
        select distinct l.member_id, e.work_id
        from loan l
        join copy c on c.id = l.copy_id
        join edition e on e.id = c.edition_id
        where l.library_id = ${libraryId} and l.member_id is not null
      ),
      readers as (select work_id, count(*)::float8 as n from borrowed group by work_id),
      pairs as (
        select a.work_id, b.work_id as other_id, count(*)::float8 as n
        from borrowed a
        join borrowed b on b.member_id = a.member_id and b.work_id <> a.work_id
        group by a.work_id, b.work_id
        having count(*) >= ${MIN_READERS}
      ),
      ranked as (
        select p.work_id, p.other_id, p.n / sqrt(x.n * y.n) as score,
               row_number() over (
                 partition by p.work_id
                 order by p.n / sqrt(x.n * y.n) desc, p.n desc, p.other_id
               ) as place
        from pairs p
        join readers x on x.work_id = p.work_id
        join readers y on y.work_id = p.other_id
      )
      select work_id, other_id, score from ranked
      where place <= ${PER_WORK}
      order by work_id, place
    `),
  ) as { work_id: string; other_id: string; score: number }[];
  return rows.map((r) => ({
    workId: r.work_id,
    otherWorkId: r.other_id,
    score: Number(r.score),
  }));
}

/**
 * Replaces one library's scores: a pair that no longer has enough linked loans behind it is gone the
 * same night. Works the discovery database doesn't know are left out.
 */
export async function saveBorrowedTogether(
  discovery: DiscoveryDb,
  libraryId: string,
  scores: TogetherScore[],
): Promise<number> {
  return discovery.transaction(async (tx) => {
    await tx
      .delete(workSim)
      .where(
        and(eq(workSim.libraryId, libraryId), eq(workSim.kind, "co_borrow")),
      );
    const ids = [...new Set(scores.map((s) => s.workId))];
    const known = new Set<string>();
    for (let i = 0; i < ids.length; i += BATCH)
      for (const w of await tx
        .select({ id: work.id })
        .from(work)
        .where(inArray(work.id, ids.slice(i, i + BATCH))))
        known.add(w.id);
    const rows = scores
      .filter((s) => known.has(s.workId) && known.has(s.otherWorkId))
      .map((s) => ({ ...s, libraryId, kind: "co_borrow" as const }));
    for (let i = 0; i < rows.length; i += BATCH)
      await tx.insert(workSim).values(rows.slice(i, i + BATCH));
    return rows.length;
  });
}

/** Works most often borrowed by this work's readers in this library, closest first. */
export async function togetherWith(
  discovery: DiscoveryDb,
  libraryId: string,
  workId: string,
): Promise<string[]> {
  const rows = await discovery
    .select({ id: workSim.otherWorkId })
    .from(workSim)
    .where(
      and(
        eq(workSim.libraryId, libraryId),
        eq(workSim.workId, workId),
        eq(workSim.kind, "co_borrow"),
      ),
    )
    .orderBy(desc(workSim.score), workSim.otherWorkId)
    .limit(PER_WORK);
  return rows.map((r) => r.id);
}
