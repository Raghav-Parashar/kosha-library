// Catalogue reads and keyword + trigram search over the library's editions. Open to anyone (an OPAC).
import { copy, edition, hold, rowsOf, searchLog } from "@kosha/db";
import { and, asc, eq, gt, inArray, or, sql } from "drizzle-orm";
import { type AgeBand, suits } from "./ages";
import { type Db, loadLibrary } from "./context";
import { localDate } from "./dates";
import { DomainError } from "./errors";
import { expireReadyHolds, waitForEdition } from "./holds";
import {
  clampLimit,
  decodeCursor,
  encodeCursor,
  type Page,
  type PageRequest,
  toPage,
  UUID,
} from "./pagination";
import type { WaitEstimate } from "./rules";

export interface Availability {
  copies: number;
  available: number;
  onLoan: number;
  onHoldShelf: number;
  holdsWaiting: number;
}

export interface EditionSummary {
  id: string;
  workId: string;
  title: string;
  subtitle: string | null;
  authors: string[];
  authorLine: string;
  year: number | null;
  publisher: string | null;
  language: string;
  isbn13: string | null;
  callNumber: string | null;
  coverId: number | null;
  availability: Availability;
}

export interface SearchHit extends EditionSummary {
  score: number;
}

export const MAX_QUERY_LENGTH = 200;

/** Lower-cased, whitespace-collapsed, capped. Used for matching and for the anonymised log. */
export function normaliseQuery(q: string): string {
  return q
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .slice(0, MAX_QUERY_LENGTH);
}

function callNumber(e: {
  callNumberClass: string | null;
  callNumberCutter: string | null;
}): string | null {
  return (
    [e.callNumberClass, e.callNumberCutter].filter(Boolean).join(" ") || null
  );
}

export async function availabilityFor(
  db: Db,
  editionIds: string[],
): Promise<Map<string, Availability>> {
  const out = new Map<string, Availability>();
  for (const id of editionIds)
    out.set(id, {
      copies: 0,
      available: 0,
      onLoan: 0,
      onHoldShelf: 0,
      holdsWaiting: 0,
    });
  if (editionIds.length === 0) return out;
  const copies = await db
    .select({
      editionId: copy.editionId,
      copies: sql<number>`count(*) filter (where ${copy.status} not in ('lost', 'damaged', 'withdrawn'))`,
      available: sql<number>`count(*) filter (where ${copy.status} = 'available')`,
      onLoan: sql<number>`count(*) filter (where ${copy.status} = 'on_loan')`,
      onHoldShelf: sql<number>`count(*) filter (where ${copy.status} = 'on_hold_shelf')`,
    })
    .from(copy)
    .where(inArray(copy.editionId, editionIds))
    .groupBy(copy.editionId);
  for (const c of copies) {
    const a = out.get(c.editionId);
    if (a)
      Object.assign(a, {
        copies: Number(c.copies),
        available: Number(c.available),
        onLoan: Number(c.onLoan),
        onHoldShelf: Number(c.onHoldShelf),
      });
  }
  const holds = await db
    .select({ editionId: hold.editionId, n: sql<number>`count(*)` })
    .from(hold)
    .where(and(inArray(hold.editionId, editionIds), eq(hold.status, "waiting")))
    .groupBy(hold.editionId);
  for (const h of holds) {
    const a = out.get(h.editionId);
    if (a) a.holdsWaiting = Number(h.n);
  }
  return out;
}

export async function editionSummaries(
  db: Db,
  rows: (typeof edition.$inferSelect)[],
): Promise<EditionSummary[]> {
  const avail = await availabilityFor(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((e) => ({
    id: e.id,
    workId: e.workId,
    title: e.title,
    subtitle: e.subtitle,
    authors: e.authors,
    authorLine: e.authorLine,
    year: e.year,
    publisher: e.publisher,
    language: e.language,
    isbn13: e.isbn13,
    callNumber: callNumber(e),
    coverId: e.coverId,
    availability: avail.get(e.id) ?? {
      copies: 0,
      available: 0,
      onLoan: 0,
      onHoldShelf: 0,
      holdsWaiting: 0,
    },
  }));
}

export interface SearchInput extends PageRequest {
  libraryId: string;
  q: string;
  /** Whose shelves these are: readerBand(actor). */
  age: AgeBand;
  /**
   * Work ids close in meaning to the query, closest first. Asked only when the words themselves
   * match little, so most searches never spend an embedding.
   */
  semantic?: ((q: string) => Promise<string[]>) | undefined;
  /**
   * Write the anonymised search log (first page only). A young reader's search is never logged: a
   * hidden book would read as one the library lacks.
   */
  log?: boolean | undefined;
  now?: Date | undefined;
}

/** Below this many word matches, subjects are read too, and then meaning. */
export const SEMANTIC_BELOW = 8;

/** Languages a reader may ask for by name. English is most of the shelves, so it narrows nothing. */
const LANGUAGES = JSON.stringify({
  hi: "Hindi",
  bn: "Bengali",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
  mr: "Marathi",
  pa: "Punjabi",
  sa: "Sanskrit",
  ta: "Tamil",
  te: "Telugu",
  ur: "Urdu",
});

/**
 * Editions whose title, subjects and language hold every word asked for ("python programming",
 * "hindi"). Not in the search index, so it is read only when titles and authors match little.
 */
async function subjectIds(
  db: Db,
  { libraryId, age }: Pick<SearchInput, "libraryId" | "age">,
  q: string,
): Promise<string[]> {
  const words = sql`to_tsvector('english', e.title || ' ' || array_to_string(e.subjects, ', ') || ' ' || coalesce(${LANGUAGES}::jsonb ->> e.language, ''))`;
  const r = await db.execute(sql`
    with q as (select websearch_to_tsquery('english', ${q}) as en)
    select e.id
    from edition e, q
    where e.library_id = ${libraryId}
      and ${suits(age, sql`e.age_band`)}
      and ${words} @@ q.en
    order by ts_rank_cd(${words}, q.en) desc, e.title asc, e.id asc
    limit 40
  `);
  return rowsOf<{ id: string }>(r).map((x) => x.id);
}

/**
 * Keyword (weighted full-text) plus trigram search over this library's editions. When those match
 * little, books on the subject come next (ahead of near-spellings), then works close in meaning. All user text is bound as parameters.
 */
export async function searchCatalog(
  db: Db,
  input: SearchInput,
): Promise<Page<SearchHit> & { total: number }> {
  const q = normaliseQuery(input.q);
  if (!q)
    throw new DomainError(
      "validation_failed",
      "Search for at least one character",
    );
  const limit = clampLimit(input.limit);
  const cursor = decodeCursor(input.cursor, ["o"] as const);
  const offset = cursor ? Math.max(0, Math.trunc(Number(cursor.o)) || 0) : 0;

  const result = await db.execute(sql`
    with q as (select websearch_to_tsquery('english', ${q}) as en, plainto_tsquery('simple', ${q}) as simple)
    select e.id,
           ts_rank_cd(e.search, q.en) + ts_rank_cd(e.search, q.simple) as keyword,
           greatest(similarity(e.title, ${q}), word_similarity(${q}, e.title), word_similarity(${q}, e.author_line)) as fuzzy,
           count(*) over () as total
    from edition e, q
    where e.library_id = ${input.libraryId}
      and ${suits(input.age, sql`e.age_band`)}
      and (e.search @@ q.en or e.search @@ q.simple or e.title % ${q} or ${q} <% e.title or ${q} <% e.author_line)
    order by (ts_rank_cd(e.search, q.en) + ts_rank_cd(e.search, q.simple)) * 2
             + greatest(similarity(e.title, ${q}), word_similarity(${q}, e.title), word_similarity(${q}, e.author_line)) desc,
             e.title asc, e.id asc
    limit ${limit + 1} offset ${offset}
  `);
  const hits = rowsOf<{
    id: string;
    keyword: number;
    fuzzy: number;
    total: string | number;
  }>(result);
  const matched = Number(hits[0]?.total ?? 0);
  const sparse = offset === 0 && matched < SEMANTIC_BELOW && matched < limit;
  const found = new Set(hits.map((h) => h.id));
  const about = sparse
    ? (await subjectIds(db, input, q)).filter((id) => !found.has(id))
    : [];
  const total = matched + about.length;

  if (input.log !== false && offset === 0 && input.age === "adult") {
    const lib = await loadLibrary(db, input.libraryId);
    await db.insert(searchLog).values({
      libraryId: input.libraryId,
      query: q,
      resultCount: total,
      day: localDate(input.now ?? new Date(), lib.timezone),
    });
  }

  const page = hits.slice(0, limit);
  if (about.length > 0) {
    // A book on the subject answers better than one that is only spelled a little like the question.
    const at = page.findIndex((h) => Number(h.keyword) === 0);
    page.splice(
      at === -1 ? page.length : at,
      0,
      ...about.map((id) => ({ id, keyword: 0, fuzzy: 0, total })),
    );
    page.length = Math.min(page.length, limit);
  }
  // Meaning only adds to a short first page: words the reader typed always come first. The log above
  // keeps the word count, so "nothing found" still tells the librarians what to buy.
  const extra =
    input.semantic && offset === 0 && total < SEMANTIC_BELOW && total < limit
      ? await semanticIds(
          db,
          input,
          await input.semantic(q),
          new Set(page.map((h) => h.id)),
          limit - page.length,
        )
      : [];
  for (const id of extra) page.push({ id, keyword: 0, fuzzy: 0, total });
  const ids = page.map((h) => h.id);
  const rows = ids.length
    ? await db.select().from(edition).where(inArray(edition.id, ids))
    : [];
  const byId = new Map(
    (await editionSummaries(db, rows)).map((s) => [s.id, s]),
  );
  const items = page.flatMap((h) => {
    const s = byId.get(h.id);
    return s ? [{ ...s, score: Number(h.keyword) * 2 + Number(h.fuzzy) }] : [];
  });
  return {
    items,
    total: total + extra.length,
    nextCursor:
      hits.length > limit ? encodeCursor({ o: offset + limit }) : null,
  };
}

/** This library's editions of the works given, in their order, leaving out ones already shown. */
async function semanticIds(
  db: Db,
  { libraryId, age }: Pick<SearchInput, "libraryId" | "age">,
  workIds: string[],
  shown: Set<string>,
  room: number,
): Promise<string[]> {
  if (workIds.length === 0) return [];
  const rows = await db
    .select({ id: edition.id, workId: edition.workId })
    .from(edition)
    .where(
      and(
        eq(edition.libraryId, libraryId),
        inArray(edition.workId, workIds),
        suits(age),
      ),
    );
  const done = new Set(
    rows.filter((r) => shown.has(r.id)).map((r) => r.workId),
  );
  const out: string[] = [];
  for (const workId of workIds) {
    const e = rows.find((r) => r.workId === workId);
    if (e && !done.has(workId) && out.length < room) out.push(e.id);
  }
  return out;
}

export async function getEdition(
  db: Db,
  libraryId: string,
  editionId: string,
  age: AgeBand,
): Promise<EditionSummary> {
  if (!UUID.test(editionId)) throw new DomainError("not_found");
  const rows = await db
    .select()
    .from(edition)
    .where(
      and(
        eq(edition.id, editionId),
        eq(edition.libraryId, libraryId),
        suits(age),
      ),
    );
  const [s] = await editionSummaries(db, rows);
  if (!s) throw new DomainError("not_found");
  return s;
}

export interface ListEditionsInput extends PageRequest {
  libraryId: string;
  /** Whose shelves these are: readerBand(actor). */
  age: AgeBand;
  workId?: string | undefined;
}

export async function listEditions(
  db: Db,
  input: ListEditionsInput,
): Promise<Page<EditionSummary>> {
  const limit = clampLimit(input.limit);
  const cursor = decodeCursor(input.cursor, ["title", "id"] as const);
  const filters = [eq(edition.libraryId, input.libraryId), suits(input.age)];
  if (input.workId) filters.push(eq(edition.workId, input.workId));
  if (cursor) {
    const title = String(cursor.title);
    const id = String(cursor.id);
    if (!UUID.test(id))
      throw new DomainError("validation_failed", "Invalid cursor");
    filters.push(
      or(
        gt(edition.title, title),
        and(eq(edition.title, title), gt(edition.id, id)),
      ) as ReturnType<typeof eq>,
    );
  }
  const rows = await db
    .select()
    .from(edition)
    .where(and(...filters))
    .orderBy(asc(edition.title), asc(edition.id))
    .limit(limit + 1);
  const page = toPage(rows, limit, (e) => ({ title: e.title, id: e.id }));
  return {
    items: await editionSummaries(db, page.items),
    nextCursor: page.nextCursor,
  };
}

export interface WorkView {
  workId: string;
  title: string;
  authorLine: string;
  editions: EditionSummary[];
  availability: Availability;
  /** What a new hold would wait, as an estimate. Null when a copy is on the shelf. */
  waitForNewHold: (WaitEstimate & { isDemo: boolean }) | null;
}

/** A work as this library holds it: its editions, combined availability and the wait for a new hold. */
export async function getWork(
  db: Db,
  input: { libraryId: string; workId: string; age: AgeBand; now?: Date },
): Promise<WorkView> {
  const now = input.now ?? new Date();
  const rows = await db
    .select()
    .from(edition)
    .where(
      and(
        eq(edition.libraryId, input.libraryId),
        eq(edition.workId, input.workId),
        suits(input.age),
      ),
    )
    .orderBy(asc(edition.year), asc(edition.id));
  if (rows.length === 0) throw new DomainError("not_found");
  await expireReadyHolds(db, {
    libraryId: input.libraryId,
    now,
    editionIds: rows.map((r) => r.id),
  });
  const editions = await editionSummaries(db, rows);
  const availability = editions.reduce<Availability>(
    (a, e) => ({
      copies: a.copies + e.availability.copies,
      available: a.available + e.availability.available,
      onLoan: a.onLoan + e.availability.onLoan,
      onHoldShelf: a.onHoldShelf + e.availability.onHoldShelf,
      holdsWaiting: a.holdsWaiting + e.availability.holdsWaiting,
    }),
    { copies: 0, available: 0, onLoan: 0, onHoldShelf: 0, holdsWaiting: 0 },
  );
  const first = editions[0] as EditionSummary;
  let waitForNewHold: WorkView["waitForNewHold"] = null;
  if (availability.available === 0) {
    // Estimate against the edition with the most copies.
    const target =
      [...editions].sort(
        (a, b) => b.availability.copies - a.availability.copies,
      )[0] ?? first;
    const lib = await loadLibrary(db, input.libraryId);
    waitForNewHold = await waitForEdition(
      db,
      lib,
      target.id,
      target.availability.holdsWaiting + 1,
      now,
    );
  }
  return {
    workId: input.workId,
    title: first.title,
    authorLine: first.authorLine,
    editions,
    availability,
    waitForNewHold,
  };
}

export interface CopyView {
  id: string;
  editionId: string;
  accessionNo: string;
  barcode: string;
  shelf: string;
  status: (typeof copy.$inferSelect)["status"];
}

export interface ListCopiesInput extends PageRequest {
  libraryId: string;
  /** Whose shelves these are: readerBand(actor). */
  age: AgeBand;
  editionId?: string | undefined;
  barcode?: string | undefined;
}

export async function listCopies(
  db: Db,
  input: ListCopiesInput,
): Promise<Page<CopyView>> {
  const limit = clampLimit(input.limit);
  const cursor = decodeCursor(input.cursor, ["a"] as const);
  const filters = [eq(copy.libraryId, input.libraryId), suits(input.age)];
  if (input.editionId) {
    if (!UUID.test(input.editionId)) return { items: [], nextCursor: null };
    filters.push(eq(copy.editionId, input.editionId));
  }
  if (input.barcode) filters.push(eq(copy.barcode, input.barcode));
  if (cursor) filters.push(gt(copy.accessionNo, String(cursor.a)));
  const rows = await db
    .select({
      id: copy.id,
      editionId: copy.editionId,
      accessionNo: copy.accessionNo,
      barcode: copy.barcode,
      shelf: copy.shelf,
      status: copy.status,
    })
    .from(copy)
    .innerJoin(edition, eq(edition.id, copy.editionId))
    .where(and(...filters))
    .orderBy(asc(copy.accessionNo))
    .limit(limit + 1);
  return toPage(rows, limit, (c) => ({ a: c.accessionNo }));
}
