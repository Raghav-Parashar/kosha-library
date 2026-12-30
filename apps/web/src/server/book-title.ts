// The name of a book for the browser's tab and for shared links. Server-only.
import { getWork, isDomainError, readerBand } from "@kosha/core";
import { visitedLibrary } from "./library";
import { currentMember } from "./session";

/**
 * Null whenever the page itself wouldn't show the book: not held, hidden from a young reader, or the
 * database is away. A title must not name what the page keeps back.
 */
export async function bookTitle(
  id: string,
): Promise<{ title: string; authorLine: string } | null> {
  try {
    const me = await currentMember();
    if (me.status === "unavailable") return null;
    const at = await visitedLibrary();
    if (!at.ok) return null;
    const { editions } = await getWork(at.services.db, {
      libraryId: at.libraryId,
      workId: decodeURIComponent(id),
      age: readerBand(me.status === "signed-in" ? me.actor : null),
      now: new Date(),
    });
    const first = editions[0];
    return first ? { title: first.title, authorLine: first.authorLine } : null;
  } catch (err) {
    if (err instanceof URIError || isDomainError(err)) return null;
    throw err;
  }
}
