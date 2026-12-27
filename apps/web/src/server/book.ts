// Everything the book page shows, for one actor (spec §3). Server-only. Reads go through core with
// the session's actor; "you" is the asker's own hold and loan only, for staff too.
import {
  type Actor,
  copiesForWork,
  type Db,
  getWork,
  holdQueue,
  isDomainError,
  isStaff,
  listHolds,
  listLoans,
  loadLibrary,
  readerBand,
} from "@kosha/core";
import { type DiscoveryDb, edition, work } from "@kosha/db";
import { and, eq } from "drizzle-orm";
import type { BookData, BookYou } from "@/components/book/types";
import { clothFor } from "@/components/books/fromEdition";

export async function loadBook(
  db: Db,
  libraryId: string,
  actor: Actor | null,
  workId: string,
  now: Date,
  discovery: DiscoveryDb | null,
): Promise<BookData | null> {
  let view: Awaited<ReturnType<typeof getWork>>;
  try {
    view = await getWork(db, {
      libraryId,
      workId,
      age: readerBand(actor),
      now,
    });
  } catch (e) {
    if (isDomainError(e) && e.code === "not_found") return null;
    throw e;
  }

  // The edition shown first: one with a copy on the shelf, else the most copies (stable on ties).
  const ranked = [...view.editions].sort(
    (a, b) =>
      Number(b.availability.available > 0) -
        Number(a.availability.available > 0) ||
      b.availability.copies - a.availability.copies,
  );
  const first = ranked[0];
  const holdEditionId =
    first && first.availability.copies > 0 ? first.id : null;

  const [lib, copies, queue] = await Promise.all([
    loadLibrary(db, libraryId),
    copiesForWork(db, libraryId, workId, now),
    holdQueue(db, libraryId, actor, workId, now, 5, holdEditionId),
  ]);

  let disc: BookData["discovery"] = null;
  if (discovery) {
    try {
      const [d] = await discovery
        .select()
        .from(work)
        .where(eq(work.id, workId));
      if (d) disc = { subjects: d.subjects, description: d.description };
    } catch (err) {
      // Log only the error type: a pg error can carry the host and user.
      const e = err as { name?: unknown; code?: unknown } | null;
      console.warn("[book] discovery lookup failed", {
        name: e?.name,
        ...(e?.code !== undefined && { code: e.code }),
      });
    }
  }

  let you: BookYou | null = null;
  if (actor) {
    const [holds, loans] = await Promise.all([
      listHolds(db, actor, {
        status: "open",
        memberId: actor.memberId,
        limit: 100,
        now,
      }),
      listLoans(db, actor, {
        status: "active",
        memberId: actor.memberId,
        limit: 100,
        now,
      }),
    ]);
    const h = holds.items.find((x) => x.edition.workId === workId);
    const l = loans.items.find((x) => x.edition.workId === workId);
    you = {
      hold: h
        ? {
            id: h.id,
            status: h.status === "ready" ? "ready" : "waiting",
            position: h.position,
            readyUntil: h.readyUntil?.toISOString() ?? null,
            pickupShelf: h.pickupShelf,
            wait: h.wait
              ? {
                  lowDays: h.wait.lowDays,
                  highDays: h.wait.highDays,
                  isDemo: h.wait.isDemo,
                }
              : null,
          }
        : null,
      loan: l
        ? {
            id: l.id,
            dueDate: l.dueDate,
            isOverdue: l.isOverdue,
            renewals: l.renewals,
          }
        : null,
    };
  }

  let staff: BookData["staff"] = null;
  if (actor && isStaff(actor)) {
    const bands = await db
      .selectDistinct({ ageBand: edition.ageBand })
      .from(edition)
      .where(and(eq(edition.libraryId, libraryId), eq(edition.workId, workId)));
    // Editions that disagree (one filed later, say) read as not marked, so someone looks.
    staff = {
      ageBand: bands.length === 1 ? (bands[0]?.ageBand ?? null) : null,
    };
  }

  const w = view.waitForNewHold;
  return {
    workId,
    title: view.title,
    authorLine: view.authorLine,
    cloth: clothFor(workId),
    publisher: first?.publisher ?? null,
    year: first?.year ?? null,
    callNumber: first?.callNumber ?? null,
    isbn13: first?.isbn13 ?? null,
    availability: view.availability,
    holdEditionId,
    editions: view.editions.map((e) => ({
      id: e.id,
      year: e.year,
      publisher: e.publisher,
      isbn13: e.isbn13,
      callNumber: e.callNumber,
      copies: e.availability.copies,
      available: e.availability.available,
    })),
    copies,
    queue,
    waitForNewHold: w
      ? { lowDays: w.lowDays, highDays: w.highDays, isDemo: w.isDemo }
      : null,
    discovery: disc,
    signedIn: actor !== null,
    demoSignIn: lib.isDemo,
    you,
    staff,
    timezone: lib.timezone,
    now: now.toISOString(),
    pickupShelf: lib.pickupShelf,
  };
}
