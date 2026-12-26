// Collections page data: display tables from the discovery database (spec §4), each book's true
// availability from circulation. Public within the library; a young reader sees the books marked for them.
import { type AgeBand, availabilityFor, type Db, suits } from "@kosha/core";
import {
  collection,
  collectionItem,
  type DiscoveryDb,
  edition,
} from "@kosha/db";
import { and, asc, eq, inArray } from "drizzle-orm";

export interface CollectionsData {
  available: boolean;
  collections: {
    slug: string;
    title: string;
    description: string | null;
    books: {
      workId: string;
      title: string;
      authorLine: string;
      note: string | null;
      availability: {
        copies: number;
        available: number;
        onLoan: number;
        onHoldShelf: number;
        holdsWaiting: number;
      };
    }[];
  }[];
}

export async function loadCollections(
  db: Db,
  discovery: DiscoveryDb | null,
  libraryId: string,
  age: AgeBand,
): Promise<CollectionsData> {
  if (!discovery) return { available: false, collections: [] };
  let rows: {
    id: string;
    slug: string;
    title: string;
    description: string | null;
  }[];
  let items: {
    collectionId: string;
    workId: string;
    position: number;
    note: string | null;
  }[];
  try {
    rows = await discovery
      .select({
        id: collection.id,
        slug: collection.slug,
        title: collection.title,
        description: collection.description,
      })
      .from(collection)
      .where(eq(collection.libraryId, libraryId))
      .orderBy(asc(collection.createdAt), asc(collection.slug));
    items = rows.length
      ? await discovery
          .select()
          .from(collectionItem)
          .where(
            inArray(
              collectionItem.collectionId,
              rows.map((r) => r.id),
            ),
          )
          .orderBy(asc(collectionItem.position))
      : [];
  } catch (err) {
    const e = err as { name?: unknown; code?: unknown } | null;
    console.warn("[collections] discovery lookup failed", {
      name: e?.name,
      code: e?.code,
    });
    return { available: false, collections: [] };
  }
  const workIds = [...new Set(items.map((i) => i.workId))];
  const editions = workIds.length
    ? await db
        .select({
          id: edition.id,
          workId: edition.workId,
          title: edition.title,
          authorLine: edition.authorLine,
        })
        .from(edition)
        .where(
          and(
            eq(edition.libraryId, libraryId),
            inArray(edition.workId, workIds),
            suits(age),
          ),
        )
    : [];
  const avail = await availabilityFor(
    db,
    editions.map((e) => e.id),
  );
  const byWork = new Map<
    string,
    CollectionsData["collections"][number]["books"][number]
  >();
  for (const e of editions) {
    const a = avail.get(e.id);
    const prev = byWork.get(e.workId);
    if (!a) continue;
    if (!prev)
      byWork.set(e.workId, {
        workId: e.workId,
        title: e.title,
        authorLine: e.authorLine,
        note: null,
        availability: { ...a },
      });
    else
      for (const k of Object.keys(a) as (keyof typeof a)[])
        prev.availability[k] += a[k];
  }
  return {
    available: true,
    collections: rows
      .map((r) => ({
        slug: r.slug,
        title: r.title,
        description: r.description,
        books: items
          .filter((i) => i.collectionId === r.id)
          .flatMap((i) => {
            const b = byWork.get(i.workId);
            return b ? [{ ...b, note: i.note }] : [];
          }),
      }))
      // A table with nothing on it for a young reader is left out.
      .filter((c) => age === "adult" || c.books.length > 0),
  };
}
