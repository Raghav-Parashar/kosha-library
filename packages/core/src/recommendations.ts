// "Because you borrowed …" shelf for Home (DESIGN.md §4 Home). Content-based and explainable:
// books that share an author or subjects with something the member read. Uses reading history
// only when the member opted in (spec §8); otherwise falls back to what is popular, which needs
// no personal data at all.
import { copy, edition, hold, loan, member, readingLog } from "@kosha/db";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Actor } from "./actor";
import { readerBand, suits } from "./ages";
import { type Availability, availabilityFor } from "./catalog";
import type { Db } from "./context";

export interface RecommendedEdition {
  id: string;
  workId: string;
  title: string;
  authors: string[];
  authorLine: string;
  subjects: string[];
  pages: number | null;
  callNumber: { class: string | null; cutter: string | null };
  availability: Availability;
  /** Why this book: shared author and/or the subjects it has in common with the anchor. */
  why: { sameAuthor: boolean; sharedSubjects: string[] };
}

export type Recommendations =
  | {
      kind: "because";
      anchor: { editionId: string; title: string };
      items: RecommendedEdition[];
    }
  | { kind: "popular"; items: RecommendedEdition[] };

type EditionRow = typeof edition.$inferSelect;

const ANCHOR_CANDIDATES = 3;
const POPULAR_DAYS = 60;

/** What two editions have in common, and how much it counts. */
export function score(
  anchor: EditionRow,
  e: EditionRow,
): RecommendedEdition["why"] & { score: number } {
  const authors = new Set(anchor.authors);
  const subjects = new Set(anchor.subjects);
  const sameAuthor = e.authors.some((a) => authors.has(a));
  const sharedSubjects = e.subjects.filter((s) => subjects.has(s));
  return {
    sameAuthor,
    sharedSubjects,
    score: (sameAuthor ? 3 : 0) + sharedSubjects.length,
  };
}

async function view(
  db: Db,
  rows: { e: EditionRow; why: RecommendedEdition["why"] }[],
): Promise<RecommendedEdition[]> {
  const avail = await availabilityFor(
    db,
    rows.map((r) => r.e.id),
  );
  return rows.map(({ e, why }) => ({
    id: e.id,
    workId: e.workId,
    title: e.title,
    authors: e.authors,
    authorLine: e.authorLine,
    subjects: e.subjects,
    pages: e.pages,
    callNumber: { class: e.callNumberClass, cutter: e.callNumberCutter },
    availability: avail.get(e.id) as Availability,
    why,
  }));
}

/** Editions the member already has, has read, or is waiting for: never suggest those. */
async function excludedFor(db: Db, actor: Actor): Promise<Set<string>> {
  const [loans, holds, reads] = await Promise.all([
    db
      .select({ editionId: copy.editionId })
      .from(loan)
      .innerJoin(copy, eq(copy.id, loan.copyId))
      .where(and(eq(loan.memberId, actor.memberId), isNull(loan.returnedAt))),
    db
      .select({ editionId: hold.editionId })
      .from(hold)
      .where(
        and(
          eq(hold.memberId, actor.memberId),
          inArray(hold.status, ["waiting", "ready"]),
        ),
      ),
    db
      .select({ editionId: readingLog.editionId })
      .from(readingLog)
      .where(eq(readingLog.memberId, actor.memberId)),
  ]);
  return new Set([...loans, ...holds, ...reads].map((r) => r.editionId));
}

/**
 * Up to `limit` suggestions for the acting member. With reading history opted in, the anchor is
 * whichever of the last few books they read has the most related books on the shelves.
 */
export async function recommendationsFor(
  db: Db,
  actor: Actor,
  input: { limit?: number; now?: Date } = {},
): Promise<Recommendations> {
  const limit = Math.max(1, Math.min(12, input.limit ?? 6));
  const [me] = await db
    .select()
    .from(member)
    .where(eq(member.id, actor.memberId));
  const excluded = await excludedFor(db, actor);
  const suitsReader = suits(readerBand(actor));

  if (me?.historyOptIn) {
    const recent = await db
      .select({ editionId: readingLog.editionId })
      .from(readingLog)
      .where(
        and(
          eq(readingLog.memberId, actor.memberId),
          eq(readingLog.libraryId, actor.libraryId),
        ),
      )
      .orderBy(desc(readingLog.returnedAt))
      .limit(ANCHOR_CANDIDATES);
    if (recent.length) {
      const all = await db
        .select()
        .from(edition)
        .where(and(eq(edition.libraryId, actor.libraryId), suitsReader));
      let best: {
        anchor: EditionRow;
        ranked: {
          e: EditionRow;
          why: RecommendedEdition["why"];
          score: number;
        }[];
      } | null = null;
      for (const { editionId } of recent) {
        const anchor = all.find((e) => e.id === editionId);
        if (!anchor) continue;
        const ranked = all
          .filter((e) => e.id !== anchor.id && !excluded.has(e.id))
          .map((e) => {
            const s = score(anchor, e);
            return {
              e,
              why: {
                sameAuthor: s.sameAuthor,
                sharedSubjects: s.sharedSubjects,
              },
              score: s.score,
            };
          })
          .filter((r) => r.score > 0)
          .sort(
            (a, b) => b.score - a.score || a.e.title.localeCompare(b.e.title),
          );
        if (!best || ranked.length > best.ranked.length)
          best = { anchor, ranked };
      }
      if (best?.ranked.length) {
        return {
          kind: "because",
          anchor: { editionId: best.anchor.id, title: best.anchor.title },
          items: await view(db, best.ranked.slice(0, limit)),
        };
      }
    }
  }

  // Popular: most borrowed in the library recently, nothing personal involved.
  const since = new Date(
    (input.now ?? new Date()).getTime() - POPULAR_DAYS * 86_400_000,
  );
  const popular = await db
    .select({ editionId: copy.editionId, n: sql<number>`count(*)::int` })
    .from(loan)
    .innerJoin(copy, eq(copy.id, loan.copyId))
    .innerJoin(edition, eq(edition.id, copy.editionId))
    .where(
      and(
        eq(loan.libraryId, actor.libraryId),
        gte(loan.issuedAt, since),
        suitsReader,
      ),
    )
    .groupBy(copy.editionId)
    .orderBy(desc(sql`count(*)`))
    .limit(limit * 3);
  const ids = popular
    .map((p) => p.editionId)
    .filter((id) => !excluded.has(id))
    .slice(0, limit);
  const rows = ids.length
    ? await db
        .select()
        .from(edition)
        .where(
          and(inArray(edition.id, ids), eq(edition.libraryId, actor.libraryId)),
        )
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    kind: "popular",
    items: await view(
      db,
      ids.flatMap((id) => {
        const e = byId.get(id);
        return e ? [{ e, why: { sameAuthor: false, sharedSubjects: [] } }] : [];
      }),
    ),
  };
}
