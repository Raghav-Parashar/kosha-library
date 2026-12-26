// Meaning-based and borrowed-together lookups in the discovery index. Always optional: without an embedder, embeddings or a
// reachable database they find nothing, and search goes on by words alone. Server-only.
import type { Embedder } from "@kosha/ai";
import { togetherWith } from "@kosha/core";
import { type DiscoveryDb, workEmbedding } from "@kosha/db";
import { asc, eq, sql } from "drizzle-orm";

/**
 * Cosine distance beyond which a book is not "close". bge-small packs unrelated texts tightly, so this
 * is stricter than it looks. A starting value: tune it against real queries once books are embedded.
 */
export const MAX_DISTANCE = 0.4;
const TIMEOUT_MS = 700;
const MIN_CHARS = 4;
const REMEMBER = 500;

function warn(what: string, err: unknown) {
  // The error type only: a pg or fetch error can carry the host, user or query.
  console.warn(`[semantic] ${what} failed`, { name: (err as Error)?.name });
}

/** Turns a query into work ids, closest first. Remembers recent queries, so typing costs little. */
export function semanticSearch(
  discovery: DiscoveryDb | null,
  embed: Embedder | undefined,
): ((q: string) => Promise<string[]>) | undefined {
  if (!discovery || !embed) return undefined;
  const seen = new Map<string, number[]>();
  return async (q) => {
    if (q.length < MIN_CHARS) return [];
    try {
      let vector = seen.get(q);
      if (!vector) {
        [vector] = await embed([q], { timeoutMs: TIMEOUT_MS });
        if (!vector) return [];
        seen.set(q, vector);
        if (seen.size > REMEMBER)
          seen.delete(seen.keys().next().value as string);
      }
      const distance = sql<number>`${workEmbedding.embedding} <=> ${JSON.stringify(vector)}::halfvec`;
      const rows = await discovery
        .select({ id: workEmbedding.workId, distance })
        .from(workEmbedding)
        .orderBy(asc(distance))
        .limit(40);
      return rows
        .filter((r) => Number(r.distance) <= MAX_DISTANCE)
        .map((r) => r.id);
    } catch (err) {
      warn("query", err);
      return [];
    }
  };
}

/** Works nearest to one already embedded. Needs no embedder at request time. */
export async function nearestWorks(
  discovery: DiscoveryDb | null,
  workId: string,
): Promise<string[]> {
  if (!discovery) return [];
  try {
    const [own] = await discovery
      .select({ embedding: workEmbedding.embedding })
      .from(workEmbedding)
      .where(eq(workEmbedding.workId, workId));
    if (!own) return [];
    const distance = sql<number>`${workEmbedding.embedding} <=> ${JSON.stringify(own.embedding)}::halfvec`;
    const rows = await discovery
      .select({ id: workEmbedding.workId, distance })
      .from(workEmbedding)
      .orderBy(asc(distance))
      .limit(20);
    return rows
      .filter((r) => r.id !== workId && Number(r.distance) <= MAX_DISTANCE)
      .map((r) => r.id);
  } catch (err) {
    warn("neighbours", err);
    return [];
  }
}

/** What the discovery index knows is close to a work: by meaning, and by this library's borrowing. */
export async function closeWorks(
  discovery: DiscoveryDb | null,
  libraryId: string,
  workId: string,
): Promise<{ near: string[]; together: string[] }> {
  const [near, together] = await Promise.all([
    nearestWorks(discovery, workId),
    discovery
      ? togetherWith(discovery, libraryId, workId).catch((err) => {
          warn("borrowed together", err);
          return [];
        })
      : [],
  ]);
  return { near, together };
}
