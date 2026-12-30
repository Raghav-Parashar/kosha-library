// LibrarianTools bound to one actor for one turn. Server-only. Every read and proposal goes
// through @kosha/core with the session's actor; loans are named to the model only by ref.
import {
  type BookCard,
  formatDay,
  type HoldRefusal,
  type LibrarianTools,
  type LoanLine,
  type Proposal,
  type WorkDetail,
} from "@kosha/ai";
import {
  type Actor,
  createProposal,
  type Db,
  type EditionSummary,
  getEdition,
  getLoan,
  getWork,
  isDomainError,
  listFines,
  listHolds,
  listLoans,
  loadLibrary,
  localDate,
  readerBand,
  readerRules,
  searchCatalog,
  similarWorks,
} from "@kosha/core";
import { type DiscoveryDb, work } from "@kosha/db";
import { eq } from "drizzle-orm";
import { closeWorks } from "./semantic";

const toCard = (e: EditionSummary): BookCard => ({
  workId: e.workId,
  editionId: e.id,
  title: e.title,
  authorLine: e.authorLine,
  year: e.year,
  callNumber: e.callNumber,
  isbn13: e.isbn13,
  availability: e.availability,
});

/** The edition to hold: one on the shelf if any, else the one with most copies. */
function bestEdition(editions: EditionSummary[]): EditionSummary | null {
  return (
    [...editions].sort(
      (a, b) =>
        b.availability.available - a.availability.available ||
        b.availability.copies - a.availability.copies,
    )[0] ?? null
  );
}

export function librarianToolsFor(
  db: Db,
  actor: Actor,
  now: Date,
  discovery: DiscoveryDb | null,
  semantic?: (q: string) => Promise<string[]>,
): LibrarianTools {
  const age = readerBand(actor);
  const loanRefs = new Map<string, string>();

  async function work_(workId: string) {
    try {
      return await getWork(db, {
        libraryId: actor.libraryId,
        workId,
        age,
        now,
      });
    } catch (e) {
      if (isDomainError(e) && e.code === "not_found") return null;
      throw e;
    }
  }

  async function myLoans(): Promise<LoanLine[]> {
    const page = await listLoans(db, actor, {
      status: "active",
      memberId: actor.memberId,
      limit: 20,
      now,
    });
    loanRefs.clear();
    const editions = await Promise.all(
      // "adult": a book already lent to them is theirs to ask about, marked or not.
      page.items.map((l) =>
        getEdition(db, actor.libraryId, l.edition.id, "adult"),
      ),
    );
    return page.items.map((l, i) => {
      const ref = `L${i + 1}`;
      loanRefs.set(ref, l.id);
      return {
        ref,
        dueDate: l.dueDate,
        overdue: l.isOverdue,
        card: toCard(editions[i] as EditionSummary),
      };
    });
  }

  return {
    async searchCatalog(query, limit) {
      const r = await searchCatalog(db, {
        libraryId: actor.libraryId,
        q: query,
        age,
        limit,
        now,
        semantic,
      });
      return r.items.map(toCard);
    },

    async similarWorks(workId, limit) {
      const found = await similarWorks(db, {
        libraryId: actor.libraryId,
        workId,
        age,
        ...(await closeWorks(discovery, actor.libraryId, workId)),
        limit,
      });
      return found.map((f) => ({ card: toCard(f.edition), ...f.why }));
    },

    async getWork(workId): Promise<WorkDetail | null> {
      const w = await work_(workId);
      const best = w ? bestEdition(w.editions) : null;
      if (!w || !best) return null;
      let subjects: string[] = [];
      let description: string | null = null;
      if (discovery) {
        try {
          const [d] = await discovery
            .select()
            .from(work)
            .where(eq(work.id, workId));
          if (d) {
            subjects = d.subjects;
            description = d.description;
          }
        } catch (err) {
          // The discovery database is optional, but say when it fails.
          // Log only the error type: a pg error can carry the host and user.
          const e = err as { name?: unknown; code?: unknown } | null;
          console.warn("[ai] discovery lookup failed", {
            name: e?.name,
            ...(e?.code !== undefined && { code: e.code }),
          });
        }
      }
      const wait = w.waitForNewHold;
      return {
        card: {
          ...toCard(best),
          availability: w.availability,
        },
        subjects,
        description,
        wait: wait
          ? {
              lowDays: wait.lowDays,
              highDays: wait.highDays,
              isDemo: wait.isDemo,
            }
          : null,
      };
    },

    myLoans,

    async myHolds() {
      const [page, lib] = await Promise.all([
        listHolds(db, actor, {
          status: "open",
          memberId: actor.memberId,
          limit: 20,
          now,
        }),
        loadLibrary(db, actor.libraryId),
      ]);
      return Promise.all(
        page.items.map(async (h) => ({
          // "adult": as with loans, a book they already have a hold on is theirs to ask about.
          card: toCard(
            await getEdition(db, actor.libraryId, h.editionId, "adult"),
          ),
          ready: h.status === "ready",
          position: h.position,
          until: h.readyUntil ? localDate(h.readyUntil, lib.timezone) : null,
          shelf: h.pickupShelf,
          wait: h.wait && {
            lowDays: h.wait.lowDays,
            highDays: h.wait.highDays,
            isDemo: h.wait.isDemo,
          },
        })),
      );
    },

    async myFines() {
      // Every page: a total that left some out would be wrong.
      const fines: { title: string; paise: number }[] = [];
      let cursor: string | undefined;
      do {
        const page = await listFines(db, actor, {
          status: "open",
          memberId: actor.memberId,
          cursor,
        });
        for (const f of page.items)
          fines.push({
            title: f.edition?.title ?? "a returned book",
            paise: f.amountPaise,
          });
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return fines;
    },

    libraryFacts: () => readerRules(db, actor, now),

    async proposeHold(workId): Promise<Proposal | HoldRefusal> {
      const w = await work_(workId);
      const e = w ? bestEdition(w.editions) : null;
      if (!w || !e) throw new Error("not held here");
      // A slip the member couldn't stamp is no help: say what they already have instead. Core
      // refuses per edition on confirm; this looks at the whole work, the member's own only.
      const mine = { memberId: actor.memberId, limit: 50, now };
      const [holds, loans] = await Promise.all([
        listHolds(db, actor, { ...mine, status: "open" }),
        listLoans(db, actor, { ...mine, status: "active" }),
      ]);
      if (holds.items.some((h) => h.edition.workId === workId))
        return { refused: "already_held", title: e.title };
      if (loans.items.some((l) => l.edition.workId === workId))
        return { refused: "already_on_loan", title: e.title };
      const p = await createProposal(
        db,
        actor,
        { kind: "hold", editionId: e.id },
        now,
      );
      const lib = await loadLibrary(db, actor.libraryId);
      const wait = w.waitForNewHold;
      return {
        actionId: p.id,
        kind: "hold",
        slip: {
          title: e.title,
          authorLine: e.authorLine,
          fields: [
            ["Call no.", e.callNumber ?? "—"],
            w.availability.available > 0
              ? ["Pickup", `shelf ${lib.pickupShelf}`]
              : [
                  "Wait",
                  wait
                    ? `about ${wait.lowDays}–${wait.highDays} days${wait.isDemo ? " (demo estimate)" : " (estimate)"}`
                    : "in the queue",
                ],
          ],
        },
      };
    },

    async proposeRenewal(ref): Promise<Proposal> {
      if (loanRefs.size === 0) await myLoans();
      const loanId = loanRefs.get(ref);
      if (!loanId) throw new Error("unknown loan ref");
      const l = await getLoan(db, actor, loanId, now);
      const p = await createProposal(db, actor, { kind: "renew", loanId }, now);
      return {
        actionId: p.id,
        kind: "renew",
        slip: {
          title: l.edition.title,
          authorLine: l.edition.authorLine,
          fields: [
            ["Accession", l.copy.accessionNo],
            ["Due now", formatDay(l.dueDate)],
          ],
        },
      };
    },
  };
}
