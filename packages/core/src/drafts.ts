// Catalogue drafts (staff): scan an ISBN, get a draft record, check it, file it. Filing creates the
// edition and its copies in one transaction. Fields Kosha guesses are named in `estimated` and are
// shown dotted with a "check" tag until a librarian files them.
import { catalogDraft, copy, edition } from "@kosha/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { type Actor, requireStaff } from "./actor";
import type { AgeBand } from "./ages";
import { audit, type Db, inTransaction } from "./context";
import { DomainError, isUniqueViolation } from "./errors";
import { UUID } from "./pagination";

// ---------- ISBNs ----------

/** An ISBN-10 or ISBN-13 (hyphens and spaces allowed) as a checked ISBN-13, or null. */
export function toIsbn13(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const ch = s[i] as string;
      sum += (ch === "X" ? 10 : Number(ch)) * (10 - i);
    }
    if (sum % 11 !== 0) return null;
    const core = `978${s.slice(0, 9)}`;
    return core + checkDigit13(core);
  }
  if (/^\d{13}$/.test(s)) {
    return checkDigit13(s.slice(0, 12)) === s[12] ? s : null;
  }
  return null;
}

function checkDigit13(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}

// ---------- Draft fields ----------

export interface DraftFields {
  title: string;
  subtitle: string | null;
  authors: string[];
  publisher: string | null;
  year: number | null;
  pages: number | null;
  subjects: string[];
  language: string;
  callNumberClass: string | null;
  callNumberCutter: string | null;
  coverId: number | null;
  olWorkId: string | null;
  olEditionId: string | null;
  /** Never guessed: only a librarian sets it. Absent on drafts made before it existed. */
  ageBand?: AgeBand | null;
}

/** What an outside lookup (Open Library, the Library of Congress) found. Untrusted text: cleaned before it is stored. */
export interface LookupResult {
  title: string;
  subtitle?: string | null;
  authors: string[];
  publisher?: string | null;
  year?: number | null;
  pages?: number | null;
  subjects?: string[];
  language?: string | null;
  coverId?: number | null;
  olWorkId?: string | null;
  olEditionId?: string | null;
  /** A class someone already assigned (MARC 082). Without one, Kosha estimates it. */
  callNumberClass?: string | null;
  /** Which catalogue answered, when a lookup asks more than one. */
  source?: "openlibrary" | "loc";
}

export type IsbnLookup = (isbn13: string) => Promise<LookupResult | null>;

/** Zero-width and byte-order marks vanish; other control characters become spaces. */
const INVISIBLE = new Set([0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]);
function visibleOrSpace(ch: string): string {
  const c = ch.charCodeAt(0);
  if (INVISIBLE.has(c)) return "";
  return c < 0x20 || c === 0x7f ? " " : ch;
}

/** Strip markup and invisible characters, collapse spaces, cap the length (spec: untrusted metadata). */
export function cleanText(s: unknown, max = 300): string {
  if (typeof s !== "string") return "";
  return s
    .replace(/<[^>]*>/g, " ")
    .split("")
    .map(visibleOrSpace)
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** A rough Dewey class from subjects, for the spine label. Always marked "check". */
const DEWEY: [RegExp, string][] = [
  [/computer|programming|software|algorithm|data struct/i, "005"],
  [/psycholog|self-help|habit|happiness/i, "158"],
  [/philosoph/i, "100"],
  [/religio|spiritual/i, "200"],
  [/econom|money|finance|invest/i, "332"],
  [/education|exam|study/i, "370"],
  [/mathemat/i, "510"],
  [/physics|science/i, "500"],
  [/medicine|health/i, "610"],
  [/engineering/i, "620"],
  [/business|management/i, "650"],
  [/poetry|poems/i, "821"],
  [/indic|india.*fiction|fiction.*india/i, "823.91"],
  [/fiction|novel|stories/i, "823"],
  [/biograph|autobiograph|memoir/i, "920"],
  [/history/i, "900"],
];

export function estimateCallNumber(
  subjects: string[],
  authors: string[],
): { callNumberClass: string | null; callNumberCutter: string | null } {
  const joined = subjects.join(" · ");
  const cls = DEWEY.find(([re]) => re.test(joined))?.[1] ?? null;
  const surname = (authors[0] ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .at(authors[0]?.includes(",") ? 0 : -1);
  const cutter = surname
    ? surname
        .normalize("NFD")
        .replace(/[^A-Za-z]/g, "")
        .slice(0, 3)
        .toUpperCase() || null
    : null;
  return { callNumberClass: cls, callNumberCutter: cutter };
}

function fieldsFrom(found: LookupResult | null): {
  fields: DraftFields;
  estimated: string[];
} {
  const authors = (found?.authors ?? [])
    .map((a) => cleanText(a, 120))
    .filter(Boolean)
    .slice(0, 6);
  const subjects = (found?.subjects ?? [])
    .map((s) => cleanText(s, 80))
    .filter(Boolean)
    .slice(0, 8);
  const guess = estimateCallNumber(subjects, authors);
  const given = cleanText(found?.callNumberClass, 24) || null;
  const call = { ...guess, callNumberClass: given ?? guess.callNumberClass };
  const year = Number.isInteger(found?.year) ? (found?.year as number) : null;
  const pages = Number.isInteger(found?.pages)
    ? (found?.pages as number)
    : null;
  const fields: DraftFields = {
    title: cleanText(found?.title, 300),
    subtitle: cleanText(found?.subtitle, 300) || null,
    authors,
    publisher: cleanText(found?.publisher, 160) || null,
    year: year && year > 1400 && year < 2100 ? year : null,
    pages: pages && pages > 0 && pages < 20000 ? pages : null,
    subjects,
    language: cleanText(found?.language, 8) || "en",
    ...call,
    coverId: Number.isInteger(found?.coverId)
      ? (found?.coverId as number)
      : null,
    olWorkId: /^OL\d+W$/.test(found?.olWorkId ?? "")
      ? (found?.olWorkId as string)
      : null,
    olEditionId: /^OL\d+M$/.test(found?.olEditionId ?? "")
      ? (found?.olEditionId as string)
      : null,
  };
  const estimated = [
    ...(call.callNumberClass && !given ? ["callNumberClass"] : []),
    ...(call.callNumberCutter ? ["callNumberCutter"] : []),
  ];
  return { fields, estimated };
}

// ---------- Subject headings ----------

/**
 * The authorised heading for a subject, from an outside list (the Library of Congress). Null when the
 * list doesn't know it; throws when the list couldn't be asked.
 */
export type SubjectLookup = (subject: string) => Promise<string | null>;

export interface CheckedSubject {
  given: string;
  /** What was filed: the authorised heading when there is one, else the words as given. */
  filed: string;
  status: "matched" | "changed" | "unknown" | "unchecked";
}

/** Checks each subject. Never throws: a list that can't be reached leaves the words as they are. */
export async function checkSubjects(
  subjects: string[],
  lookup: SubjectLookup,
): Promise<CheckedSubject[]> {
  return Promise.all(
    [...new Set(subjects)].map(async (given): Promise<CheckedSubject> => {
      try {
        const heading = cleanText(await lookup(given), 160);
        if (!heading) return { given, filed: given, status: "unknown" };
        return {
          given,
          filed: heading,
          status: heading === given ? "matched" : "changed",
        };
      } catch {
        return { given, filed: given, status: "unchecked" };
      }
    }),
  );
}

const cleanSubjects = (subjects: string[]) =>
  subjects.map((s) => cleanText(s, 80)).filter(Boolean);

// ---------- Views ----------

export interface DraftView {
  id: string;
  isbn13: string;
  status: "draft" | "filed" | "discarded";
  source: string;
  fields: DraftFields;
  estimated: string[];
  lookupMs: number | null;
  createdAt: Date;
  editionId: string | null;
}

function view(r: typeof catalogDraft.$inferSelect): DraftView {
  return {
    id: r.id,
    isbn13: r.isbn13,
    status: r.status,
    source: r.source,
    fields: r.fields as DraftFields,
    estimated: r.estimated,
    lookupMs: r.lookupMs,
    createdAt: r.createdAt,
    editionId: r.editionId,
  };
}

/** Staff: drafts waiting to be filed, newest first. */
export async function listDrafts(db: Db, actor: Actor): Promise<DraftView[]> {
  requireStaff(actor);
  const rows = await db
    .select()
    .from(catalogDraft)
    .where(
      and(
        eq(catalogDraft.libraryId, actor.libraryId),
        eq(catalogDraft.status, "draft"),
      ),
    )
    .orderBy(desc(catalogDraft.createdAt), desc(catalogDraft.id))
    // Room for a whole MARC import (100 records) on top of what was waiting.
    .limit(200);
  return rows.map(view);
}

/**
 * Staff: draft a record for an ISBN. A book already catalogued is refused (add copies at the desk);
 * an ISBN with an open draft returns that draft. When the lookup finds nothing (or is unreachable)
 * the draft is empty, to fill in by hand.
 */
export async function createDraft(
  db: Db,
  actor: Actor,
  input: {
    isbn: string;
    lookup: IsbnLookup;
    /** Where the lookup's answer comes from, recorded on the draft. */
    source?: "openlibrary" | "marc";
    now?: Date;
  },
): Promise<DraftView> {
  requireStaff(actor);
  const isbn13 = toIsbn13(input.isbn);
  if (!isbn13)
    throw new DomainError(
      "validation_failed",
      "That isn’t a valid ISBN. Check the digits.",
    );
  const [held] = await db
    .select({ id: edition.id, title: edition.title })
    .from(edition)
    .where(
      and(eq(edition.libraryId, actor.libraryId), eq(edition.isbn13, isbn13)),
    );
  if (held)
    throw new DomainError(
      "invalid_state",
      `${held.title} is already in the catalogue.`,
      {
        editionId: held.id,
      },
    );
  const open = async () =>
    (
      await db
        .select()
        .from(catalogDraft)
        .where(
          and(
            eq(catalogDraft.libraryId, actor.libraryId),
            eq(catalogDraft.isbn13, isbn13),
            eq(catalogDraft.status, "draft"),
          ),
        )
    )[0];
  const existing = await open();
  if (existing) return view(existing);

  const started = Date.now();
  let found: LookupResult | null = null;
  try {
    found = await input.lookup(isbn13);
  } catch {
    found = null;
  }
  const lookupMs = Date.now() - started;
  const { fields, estimated } = fieldsFrom(found);
  try {
    const [row] = await db
      .insert(catalogDraft)
      .values({
        libraryId: actor.libraryId,
        isbn13,
        source: found?.title
          ? (found.source ?? input.source ?? "openlibrary")
          : "manual",
        fields,
        estimated,
        lookupMs,
        createdBy: actor.memberId,
        ...(input.now ? { createdAt: input.now } : {}),
      })
      .returning();
    if (!row) throw new DomainError("invalid_state");
    return view(row);
  } catch (e) {
    if (isUniqueViolation(e)) {
      const again = await open();
      if (again) return view(again);
    }
    throw e;
  }
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "untitled";

export interface FiledDraft {
  draft: DraftView;
  editionId: string;
  workId: string;
  copies: { accessionNo: string; barcode: string; shelf: string }[];
  /** How each subject fared against the authority list. Empty when no list was asked. */
  subjects: CheckedSubject[];
}

/**
 * Staff: file a draft. The librarian's edits win over the draft; the title is required. Creates the
 * edition and `copies` copies on `shelf`, numbered after the library's highest accession number.
 * Subjects are filed under their authorised headings where the list has one; the rest stay as given.
 */
export async function fileDraft(
  db: Db,
  actor: Actor,
  input: {
    draftId: string;
    fields?: Partial<DraftFields>;
    copies: number;
    shelf: string;
    subjectLookup?: SubjectLookup | undefined;
    now?: Date;
  },
): Promise<FiledDraft> {
  requireStaff(actor);
  if (!UUID.test(input.draftId)) throw new DomainError("not_found");
  const n = input.copies;
  if (!Number.isInteger(n) || n < 1 || n > 20)
    throw new DomainError("validation_failed", "File between 1 and 20 copies.");
  const shelf = cleanText(input.shelf, 16);
  if (!shelf)
    throw new DomainError(
      "validation_failed",
      "Give the shelf the copies go on.",
    );

  // Asked before the transaction, so a slow reply never holds the draft's lock.
  let checked: CheckedSubject[] = [];
  if (input.subjectLookup) {
    const [open] = await db
      .select({ fields: catalogDraft.fields })
      .from(catalogDraft)
      .where(
        and(
          eq(catalogDraft.id, input.draftId),
          eq(catalogDraft.libraryId, actor.libraryId),
          eq(catalogDraft.status, "draft"),
        ),
      );
    if (open)
      checked = await checkSubjects(
        cleanSubjects(
          input.fields?.subjects ?? (open.fields as DraftFields).subjects,
        ),
        input.subjectLookup,
      );
  }
  const headings = new Map(checked.map((s) => [s.given, s.filed]));

  const result = await inTransaction(db, async (tx) => {
    const [d] = await tx
      .select()
      .from(catalogDraft)
      .where(
        and(
          eq(catalogDraft.id, input.draftId),
          eq(catalogDraft.libraryId, actor.libraryId),
        ),
      )
      .for("update");
    if (!d) throw new DomainError("not_found");
    if (d.status !== "draft")
      throw new DomainError(
        "invalid_state",
        `This draft was already ${d.status}.`,
      );
    const base = d.fields as DraftFields;
    const e = input.fields ?? {};
    const authors = (e.authors ?? base.authors)
      .map((a) => cleanText(a, 120))
      .filter(Boolean);
    const f: DraftFields = {
      ...base,
      title: cleanText(e.title ?? base.title, 300),
      subtitle:
        e.subtitle === undefined
          ? base.subtitle
          : cleanText(e.subtitle, 300) || null,
      authors,
      publisher:
        e.publisher === undefined
          ? base.publisher
          : cleanText(e.publisher, 160) || null,
      year: e.year === undefined ? base.year : e.year,
      pages: e.pages === undefined ? base.pages : e.pages,
      // Two subjects can share one heading; it is filed once.
      subjects: [
        ...new Set(
          cleanSubjects(e.subjects ?? base.subjects).map(
            (s) => headings.get(s) ?? s,
          ),
        ),
      ],
      callNumberClass:
        e.callNumberClass === undefined
          ? base.callNumberClass
          : cleanText(e.callNumberClass, 24) || null,
      callNumberCutter:
        e.callNumberCutter === undefined
          ? base.callNumberCutter
          : cleanText(e.callNumberCutter, 12) || null,
      ageBand: (e.ageBand === undefined ? base.ageBand : e.ageBand) ?? null,
    };
    if (!f.title)
      throw new DomainError(
        "validation_failed",
        "A title is required to file the card.",
      );

    const [held] = await tx
      .select({ id: edition.id })
      .from(edition)
      .where(
        and(
          eq(edition.libraryId, actor.libraryId),
          eq(edition.isbn13, d.isbn13),
        ),
      );
    if (held)
      throw new DomainError(
        "invalid_state",
        "This ISBN is already in the catalogue.",
      );

    const workId = f.olWorkId ?? `kosha:${slug(f.title)}`;
    const [ed] = await tx
      .insert(edition)
      .values({
        libraryId: actor.libraryId,
        workId,
        olWorkId: f.olWorkId,
        olEditionId: f.olEditionId,
        isbn13: d.isbn13,
        title: f.title,
        subtitle: f.subtitle,
        authors: f.authors,
        authorLine: f.authors.join(", "),
        subjects: f.subjects,
        language: f.language,
        publisher: f.publisher,
        year: f.year,
        pages: f.pages,
        callNumberClass: f.callNumberClass,
        callNumberCutter: f.callNumberCutter,
        coverId: f.coverId,
        ageBand: f.ageBand,
        source: d.source,
      })
      .returning({ id: edition.id });
    if (!ed) throw new DomainError("invalid_state");

    // One numbering at a time per library, so two librarians filing at once can't collide.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`accession:${actor.libraryId}`}))`,
    );
    const [top] = await tx
      .select({
        n: sql<
          number | null
        >`max(case when ${copy.accessionNo} ~ '^[0-9]+$' then ${copy.accessionNo}::bigint end)`,
      })
      .from(copy)
      .where(eq(copy.libraryId, actor.libraryId));
    const start = Number(top?.n ?? 24_000) + 1;
    const copies = Array.from({ length: n }, (_, i) => {
      const accessionNo = String(start + i);
      return { accessionNo, barcode: `KL${accessionNo}`, shelf };
    });
    await tx.insert(copy).values(
      copies.map((c) => ({
        libraryId: actor.libraryId,
        editionId: ed.id,
        accessionNo: c.accessionNo,
        barcode: c.barcode,
        shelf: c.shelf,
      })),
    );
    const [filed] = await tx
      .update(catalogDraft)
      .set({
        status: "filed",
        fields: f,
        editionId: ed.id,
        filedAt: input.now ?? new Date(),
      })
      .where(eq(catalogDraft.id, d.id))
      .returning();
    if (!filed) throw new DomainError("invalid_state");
    return { draft: view(filed), editionId: ed.id, workId, copies };
  });
  await audit(db, actor, "draft_filed", "catalog_draft", result.draft.id, {
    editionId: result.editionId,
    copies: result.copies.length,
    subjectsChanged: checked
      .filter((s) => s.status === "changed")
      .map((s) => ({ from: s.given, to: s.filed })),
  });
  return { ...result, subjects: checked };
}

/** Staff: set a draft aside without filing it. */
export async function discardDraft(
  db: Db,
  actor: Actor,
  draftId: string,
): Promise<DraftView> {
  requireStaff(actor);
  if (!UUID.test(draftId)) throw new DomainError("not_found");
  const [row] = await db
    .update(catalogDraft)
    .set({ status: "discarded" })
    .where(
      and(
        eq(catalogDraft.id, draftId),
        eq(catalogDraft.libraryId, actor.libraryId),
        eq(catalogDraft.status, "draft"),
      ),
    )
    .returning();
  if (!row) throw new DomainError("not_found", "No open draft with that id.");
  return view(row);
}
