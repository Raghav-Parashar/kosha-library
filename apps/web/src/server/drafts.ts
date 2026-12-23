// Catalogue drafts page data (staff only). The demo library offers a few ISBNs to try: books
// readers searched for and didn't find (Command centre), when the library doesn't hold them yet.
import {
  type Actor,
  type Db,
  type DraftView,
  listDrafts,
  loadLibrary,
} from "@kosha/core";
import { edition } from "@kosha/db";
import { and, eq, inArray } from "drizzle-orm";

const DEMO_ISBNS = [
  { isbn: "9781786330895", title: "Ikigai" },
  { isbn: "9781612680194", title: "Rich Dad Poor Dad" },
  { isbn: "9781250301697", title: "The Silent Patient" },
];

export interface DraftsData {
  drafts: (Omit<DraftView, "createdAt"> & { createdAt: string })[];
  tryIsbns: { isbn: string; title: string }[];
}

export async function loadDrafts(db: Db, actor: Actor): Promise<DraftsData> {
  const [drafts, lib] = await Promise.all([
    listDrafts(db, actor),
    loadLibrary(db, actor.libraryId),
  ]);
  let tryIsbns: DraftsData["tryIsbns"] = [];
  if (lib.isDemo) {
    const held = await db
      .select({ isbn: edition.isbn13 })
      .from(edition)
      .where(
        and(
          eq(edition.libraryId, actor.libraryId),
          inArray(
            edition.isbn13,
            DEMO_ISBNS.map((d) => d.isbn),
          ),
        ),
      );
    const heldSet = new Set(held.map((h) => h.isbn));
    tryIsbns = DEMO_ISBNS.filter((d) => !heldSet.has(d.isbn));
  }
  return {
    drafts: drafts.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
    tryIsbns,
  };
}
