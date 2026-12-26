// Walk the shelves: every classed book in call-number order with its true availability. Public
// within the library, like search; a young reader sees the books marked for them.
import { type AgeBand, availabilityFor, type Db, suits } from "@kosha/core";
import { edition } from "@kosha/db";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { StackBook } from "@/components/walk/layout";

/** The aisle is drawn whole, so it stops somewhere; the catalogue's search covers the rest. */
export const STACKS_MAX = 1000;

export async function loadStacks(
  db: Db,
  libraryId: string,
  age: AgeBand,
): Promise<StackBook[]> {
  const rows = await db
    .select({
      id: edition.id,
      workId: edition.workId,
      title: edition.title,
      authorLine: edition.authorLine,
      cls: edition.callNumberClass,
      cutter: edition.callNumberCutter,
    })
    .from(edition)
    .where(
      and(
        eq(edition.libraryId, libraryId),
        isNotNull(edition.callNumberClass),
        suits(age),
      ),
    )
    .orderBy(
      asc(edition.callNumberClass),
      asc(edition.callNumberCutter),
      asc(edition.title),
      asc(edition.id),
    )
    .limit(STACKS_MAX);
  const held = await availabilityFor(
    db,
    rows.map((r) => r.id),
  );
  return rows.flatMap((r) => {
    const a = held.get(r.id);
    // A record with no copies has no place on a shelf.
    if (!a || a.copies === 0) return [];
    return [
      {
        workId: r.workId,
        title: r.title,
        authorLine: r.authorLine,
        cls: r.cls ?? "",
        cutter: r.cutter ?? "",
        availability: {
          copies: a.copies,
          available: a.available,
          holdsWaiting: a.holdsWaiting,
        },
      },
    ];
  });
}
