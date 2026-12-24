// Fills discovery works with Open Library facts. Our own title, authors and year always stand.
import { type DiscoveryDb, work } from "@kosha/db";
import { asc, eq, isNull, sql } from "drizzle-orm";
import {
  type Client,
  cleanDescription,
  matchWork,
  mergeSubjects,
} from "./openlibrary";

export interface EnrichResult {
  matched: number;
  unmatched: string[];
  failed: string[];
}

/** Every work with no Open Library id yet, so an interrupted run picks up where it stopped. */
export async function enrichWorks(
  db: DiscoveryDb,
  client: Client,
  opts: { limit?: number; log?: (line: string) => void } = {},
): Promise<EnrichResult> {
  const rows = await db
    .select()
    .from(work)
    .where(isNull(work.olWorkId))
    .orderBy(asc(work.id))
    .limit(opts.limit ?? 100_000);
  const out: EnrichResult = { matched: 0, unmatched: [], failed: [] };
  for (const w of rows) {
    try {
      const doc = matchWork(w, await client.search(w));
      if (!doc) {
        out.unmatched.push(w.title);
        continue;
      }
      const olWorkId = doc.key.slice("/works/".length);
      const [taken] = await db
        .select({ id: work.id })
        .from(work)
        .where(eq(work.olWorkId, olWorkId));
      if (taken) {
        out.unmatched.push(w.title);
        continue;
      }
      const subjects = mergeSubjects(w.subjects, doc.subject ?? []);
      await db
        .update(work)
        .set({
          olWorkId,
          coverId: doc.cover_i && doc.cover_i > 0 ? doc.cover_i : null,
          popularity: doc.readinglog_count ?? 0,
          subjects,
          subjectLine: subjects.join(", "),
          description:
            cleanDescription(await client.description(olWorkId)) ??
            w.description,
          updatedAt: sql`now()`,
        })
        .where(eq(work.id, w.id));
      out.matched++;
      opts.log?.(`${w.title} → ${olWorkId}`);
    } catch (err) {
      out.failed.push(w.title);
      opts.log?.(`${w.title}: ${(err as Error).message}`);
    }
  }
  return out;
}
