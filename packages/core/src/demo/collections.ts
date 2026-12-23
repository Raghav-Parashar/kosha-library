// The demo library's display tables (DESIGN.md: Collections), written into the discovery database
// as the spec places them: collections with librarians' tent-card notes on each book.
import { collection, collectionItem, type DiscoveryDb } from "@kosha/db";
import { eq } from "drizzle-orm";
import { workIdFor } from "./seed";

export interface DemoCollection {
  slug: string;
  title: string;
  description: string;
  items: [workSlug: string, note: string][];
}

export const DEMO_COLLECTIONS: DemoCollection[] = [
  {
    slug: "monsoon-reading",
    title: "Monsoon reading",
    description:
      "Chosen by the Central Library team · books to read with the rain outside",
    items: [
      ["malgudi-days", "Short stories for a rainy week"],
      ["god-of-small-things", "Kerala in the rain"],
      ["a-fine-balance", "For a long weekend indoors"],
      ["train-to-pakistan", "Partition, in under 200 pages"],
      ["godaan", "The village classic"],
    ],
  },
  {
    slug: "short-reads",
    title: "Short reads for a long week",
    description:
      "Chosen by the Central Library team · under 250 pages, every one worth it",
    items: [
      ["the-little-prince", "An hour, and you'll keep it for life"],
      ["the-guide", "Narayan at his most playful"],
      ["swami-and-friends", "Malgudi, through a boy's eyes"],
      ["the-alchemist", "A fable for the commute"],
      ["wings-of-fire", "Kalam, in his own words"],
    ],
  },
];

/** Replace the library's demo collections. The works must already be in discovery. */
export async function seedDemoCollections(
  db: DiscoveryDb,
  libraryId: string,
): Promise<number> {
  await db.delete(collection).where(eq(collection.libraryId, libraryId));
  let n = 0;
  for (const c of DEMO_COLLECTIONS) {
    const [row] = await db
      .insert(collection)
      .values({
        libraryId,
        slug: c.slug,
        title: c.title,
        description: c.description,
      })
      .returning({ id: collection.id });
    if (!row) continue;
    await db.insert(collectionItem).values(
      c.items.map(([slug, note], position) => ({
        collectionId: row.id,
        workId: workIdFor(slug),
        position,
        note,
      })),
    );
    n++;
  }
  return n;
}
