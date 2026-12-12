// A member's own reading log (My shelf). Written only while they keep history, and shown only
// while they still do: turning history off hides it at once. Never anyone else's.
import { edition, member, readingLog } from "@kosha/db";
import { and, desc, eq } from "drizzle-orm";
import type { Actor } from "./actor";
import type { Db } from "./context";

export interface ReadingLogEntry {
  workId: string;
  editionId: string;
  title: string;
  authorLine: string;
  borrowedAt: Date;
  returnedAt: Date;
}

export interface ReadingLog {
  /** Whether the member keeps history; when false, `items` is always empty. */
  optedIn: boolean;
  items: ReadingLogEntry[];
}

/** The acting member's log, newest return first. Staff get their own log too, never a member's. */
export async function readingLogFor(
  db: Db,
  actor: Actor,
  input: { limit?: number } = {},
): Promise<ReadingLog> {
  const limit = Math.max(1, Math.min(100, input.limit ?? 30));
  const [me] = await db
    .select({ historyOptIn: member.historyOptIn })
    .from(member)
    .where(
      and(eq(member.id, actor.memberId), eq(member.libraryId, actor.libraryId)),
    );
  if (!me?.historyOptIn) return { optedIn: false, items: [] };
  const items = await db
    .select({
      workId: readingLog.workId,
      editionId: readingLog.editionId,
      title: edition.title,
      authorLine: edition.authorLine,
      borrowedAt: readingLog.borrowedAt,
      returnedAt: readingLog.returnedAt,
    })
    .from(readingLog)
    .innerJoin(edition, eq(edition.id, readingLog.editionId))
    .where(
      and(
        eq(readingLog.memberId, actor.memberId),
        eq(readingLog.libraryId, actor.libraryId),
      ),
    )
    .orderBy(desc(readingLog.returnedAt), desc(readingLog.id))
    .limit(limit);
  return { optedIn: true, items };
}
