// One vector per work, from what a reader would describe: title, author, subjects, description.
import { EMBEDDING_MODEL, type Embedder } from "@kosha/ai";
import { type DiscoveryDb, work, workEmbedding } from "@kosha/db";
import { asc, eq, isNull, ne, or, sql } from "drizzle-orm";

const BATCH = 32;

export function embeddingText(w: {
  title: string;
  authorLine: string;
  subjectLine: string;
  description: string | null;
}): string {
  // The model reads about 512 tokens; a longer text is cut there anyway.
  return [
    `${w.title} by ${w.authorLine}`,
    w.subjectLine && `Subjects: ${w.subjectLine}`,
    w.description,
  ]
    .filter(Boolean)
    .join(". ")
    .slice(0, 1600);
}

/** Works with no vector, one from another model, or one older than the work's own last change. */
export async function embedWorks(
  db: DiscoveryDb,
  embed: Embedder,
  log: (line: string) => void = () => {},
): Promise<number> {
  const rows = await db
    .select({ w: work })
    .from(work)
    .leftJoin(workEmbedding, eq(workEmbedding.workId, work.id))
    .where(
      or(
        isNull(workEmbedding.workId),
        ne(workEmbedding.model, EMBEDDING_MODEL),
        sql`${workEmbedding.createdAt} < ${work.updatedAt}`,
      ),
    )
    .orderBy(asc(work.id));
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH).map((r) => r.w);
    const vectors = await embed(batch.map(embeddingText));
    await db
      .insert(workEmbedding)
      .values(
        batch.map((w, k) => ({
          workId: w.id,
          embedding: vectors[k] as number[],
          model: EMBEDDING_MODEL,
        })),
      )
      .onConflictDoUpdate({
        target: workEmbedding.workId,
        set: {
          embedding: sql`excluded.embedding`,
          model: sql`excluded.model`,
          createdAt: sql`now()`,
        },
      });
    log(`${Math.min(i + BATCH, rows.length)} of ${rows.length}`);
  }
  return rows.length;
}
