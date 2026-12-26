// "Something like …": held works close to one the reader named. Explainable first (a shared author or
// subjects), and joined by rank with the discovery index's nearest neighbours and with what this
// library's readers borrow together, when there are any.
import { edition } from "@kosha/db";
import { and, eq, ne } from "drizzle-orm";
import { type AgeBand, suits } from "./ages";
import { type EditionSummary, editionSummaries } from "./catalog";
import type { Db } from "./context";
import { score } from "./recommendations";

/**
 * Reciprocal-rank fusion: joins ranked lists without comparing their scores, which aren't on the
 * same scale. Ties keep the order of the first list.
 */
export function fuseRanks(lists: string[][], k = 60): string[] {
  const total = new Map<string, number>();
  for (const list of lists)
    [...new Set(list)].forEach((id, i) => {
      total.set(id, (total.get(id) ?? 0) + 1 / (k + i + 1));
    });
  return [...total].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

export interface SimilarWork {
  edition: EditionSummary;
  /** All empty when only the meaning of the text brought it here. */
  why: {
    sameAuthor: boolean;
    sharedSubjects: string[];
    /** Several of this library's readers borrowed both (see together.ts). */
    borrowedTogether: boolean;
  };
}

export async function similarWorks(
  db: Db,
  input: {
    libraryId: string;
    workId: string;
    /** Whose shelves these are: readerBand(actor). */
    age: AgeBand;
    /** Work ids nearest in meaning, closest first, from the discovery index. */
    near?: string[];
    /** Work ids often borrowed with it, most often first: togetherWith(). */
    together?: string[];
    limit?: number;
  },
): Promise<SimilarWork[]> {
  const [anchor] = await db
    .select()
    .from(edition)
    .where(
      and(
        eq(edition.libraryId, input.libraryId),
        eq(edition.workId, input.workId),
        suits(input.age),
      ),
    )
    .limit(1);
  if (!anchor) return [];
  const others = await db
    .select()
    .from(edition)
    .where(
      and(
        eq(edition.libraryId, input.libraryId),
        ne(edition.workId, input.workId),
        suits(input.age),
      ),
    );
  // One edition stands for each work.
  const byWork = new Map(others.map((e) => [e.workId, e]));
  const scored = new Map(
    [...byWork].map(([id, e]) => [id, score(anchor, e)] as const),
  );
  const shared = [...byWork.values()]
    .filter((e) => (scored.get(e.workId)?.score ?? 0) > 0)
    .sort(
      (a, b) =>
        (scored.get(b.workId)?.score ?? 0) -
          (scored.get(a.workId)?.score ?? 0) || a.title.localeCompare(b.title),
    )
    .map((e) => e.workId);
  const near = (input.near ?? []).filter((id) => byWork.has(id));
  const together = (input.together ?? []).filter((id) => byWork.has(id));
  const ids = fuseRanks([shared, near, together]).slice(0, input.limit ?? 6);
  const rows = ids.flatMap((id) => byWork.get(id) ?? []);
  const views = await editionSummaries(db, rows);
  return views.map((v) => {
    const s = scored.get(v.workId);
    return {
      edition: v,
      why: {
        sameAuthor: s?.sameAuthor ?? false,
        sharedSubjects: s?.sharedSubjects ?? [],
        borrowedTogether: together.includes(v.workId),
      },
    };
  });
}
