// MARC 21 in ISO 2709 (.mrc files), the format library systems exchange. Reading turns a file into
// drafts a librarian checks and files; writing gives the whole catalogue. UTF-8 only: the older
// MARC-8 character set is refused rather than guessed at.
import { copy, edition } from "@kosha/db";
import { asc, eq } from "drizzle-orm";
import { type Actor, requireStaff } from "./actor";
import { audit, type Db } from "./context";
import {
  cleanText,
  createDraft,
  type DraftView,
  type LookupResult,
  toIsbn13,
} from "./drafts";
import { DomainError, isDomainError } from "./errors";

const FIELD_END = 0x1e;
const RECORD_END = 0x1d;
const SUBFIELD = "\x1f";

export const MARC_MAX_BYTES = 1_000_000;
export const MARC_MAX_RECORDS = 100;

// ---------- Reading ----------

interface Field {
  tag: string;
  ind: string;
  /** Subfields in order; control fields (00X) have one entry with an empty code. */
  subs: [code: string, value: string][];
}

type Parsed = { fields: Field[] } | { problem: string };

/** Splits a file into records. A damaged record is reported and the ones after it are still read. */
export function parseMarc(bytes: Uint8Array): Parsed[] {
  const out: Parsed[] = [];
  let start = 0;
  while (start < bytes.length && out.length <= MARC_MAX_RECORDS) {
    // Some tools put line breaks between records.
    if (bytes[start] === 0x0a || bytes[start] === 0x0d) {
      start++;
      continue;
    }
    const end = bytes.indexOf(RECORD_END, start);
    if (end === -1) {
      out.push({ problem: "The record is cut short." });
      break;
    }
    out.push(parseRecord(bytes.subarray(start, end)));
    start = end + 1;
  }
  return out;
}

const digits = (s: string) => (/^\d+$/.test(s) ? Number(s) : Number.NaN);

function parseRecord(rec: Uint8Array): Parsed {
  const damaged = { problem: "This isn’t a readable MARC record." };
  if (rec.length < 25) return damaged;
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...rec.subarray(from, to));
  const base = digits(ascii(12, 17));
  if (!Number.isFinite(base) || base < 25 || base > rec.length) return damaged;
  if (ascii(9, 10) !== "a" && rec.some((b) => b > 0x7f))
    return { problem: "It uses the MARC-8 character set. Export it as UTF-8." };
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  const fields: Field[] = [];
  // The directory: twelve characters a field (tag, length, where it starts).
  for (let i = 24; i + 12 <= base - 1; i += 12) {
    const tag = ascii(i, i + 3);
    const length = digits(ascii(i + 3, i + 7));
    const from = base + digits(ascii(i + 7, i + 12));
    if (!Number.isFinite(length + from) || from + length > rec.length)
      return damaged;
    let raw: string;
    try {
      raw = utf8.decode(
        rec.subarray(from, from + length).filter((b) => b !== FIELD_END),
      );
    } catch {
      return { problem: "Its text isn’t valid UTF-8." };
    }
    if (tag.startsWith("00")) {
      fields.push({ tag, ind: "", subs: [["", raw]] });
      continue;
    }
    const [ind = "", ...subs] = raw.split(SUBFIELD);
    fields.push({
      tag,
      ind,
      subs: subs.map((s) => [s.slice(0, 1), s.slice(1)]),
    });
  }
  return { fields };
}

/** MARC's three-letter codes to the two-letter ones used here. Others are kept as they are. */
const LANGUAGES: Record<string, string> = {
  eng: "en",
  hin: "hi",
  san: "sa",
  urd: "ur",
  ben: "bn",
  mar: "mr",
  guj: "gu",
  pan: "pa",
  tam: "ta",
  tel: "te",
  kan: "kn",
  mal: "ml",
  fre: "fr",
  ger: "de",
  spa: "es",
};
const TO_MARC = Object.fromEntries(
  Object.entries(LANGUAGES).map(([marc, two]) => [two, marc]),
);

/** Drops the punctuation cataloguing rules put between parts ("Title :" / "Hutchinson,"). */
const trimIsbd = (s: string) => s.replace(/[\s/:;,=]+$/, "").trim();
/** A closing full stop goes too, unless it ends an initial ("Narayan, R. K."). */
const trimStop = (s: string) =>
  trimIsbd(s).replace(/(?<=[\p{L}\p{N})]{3})\.$/u, "");

/** "Narayan, R. K." is shown and stored as "R. K. Narayan". */
function directName(f: Field): string {
  const name = trimStop(first(f, "a"));
  const comma = name.indexOf(",");
  return f.ind[0] === "1" && comma > 0
    ? `${name.slice(comma + 1).trim()} ${name.slice(0, comma).trim()}`.trim()
    : name;
}

const first = (f: Field | undefined, code: string) =>
  f?.subs.find(([c]) => c === code)?.[1] ?? "";

/** The parts of a record a draft uses. The text is untrusted; createDraft cleans and caps it. */
export function fromMarc(fields: Field[]): {
  isbn13: string | null;
  found: LookupResult;
} {
  const all = (...tags: string[]) => fields.filter((f) => tags.includes(f.tag));
  const isbn13 =
    all("020")
      .map((f) => toIsbn13(first(f, "a").trim().split(/\s/)[0] ?? ""))
      .find(Boolean) ?? null;
  const [title] = all("245");
  const imprint = all("264").find((f) => f.ind[1] === "1") ?? all("260")[0];
  const fixed = first(all("008")[0], "");
  const year =
    /\d{4}/.exec(first(imprint, "c")) ?? /^\d{4}/.exec(fixed.slice(7));
  const pages = /(\d+)\s*(?:p|pages)\b/i.exec(first(all("300")[0], "a"));
  const language = fixed.slice(35, 38).toLowerCase();
  // "823.91/2" marks where a class may be shortened; the mark isn't part of the number.
  const dewey = /^\d{3}(?:\.\d+)?/.exec(
    first(all("082")[0], "a").replace(/[/'’]/g, ""),
  );
  return {
    isbn13,
    found: {
      title: trimStop(first(title, "a")),
      subtitle: trimStop(first(title, "b")) || null,
      authors: [
        ...new Set(all("100", "110", "700").map(directName).filter(Boolean)),
      ],
      publisher: trimIsbd(first(imprint, "b")) || null,
      year: year ? Number(year[0]) : null,
      pages: pages ? Number(pages[1]) : null,
      subjects: [
        ...new Set(
          all("650", "651", "655")
            .map((f) => trimStop(first(f, "a")))
            .filter(Boolean),
        ),
      ],
      language: /^[a-z]{3}$/.test(language)
        ? (LANGUAGES[language] ?? language)
        : null,
      callNumberClass: dewey?.[0] ?? null,
    },
  };
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const unescapeXml = (s: string) =>
  s.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,4}));/gi,
    (all, dec, hex, name) => {
      if (name) return ENTITIES[name] ?? all;
      const code = dec ? Number(dec) : Number.parseInt(hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    },
  );

/**
 * The book in a MARCXML reply that carries this ISBN. A catalogue can answer an ISBN search with
 * another book, so a record that doesn't list the number asked for is no answer.
 */
export function fromMarcXml(xml: string, isbn13: string): LookupResult | null {
  for (const [, record = ""] of xml.matchAll(
    /<record\b[^>]*>([\s\S]*?)<\/record>/g,
  )) {
    const fields: Field[] = [];
    for (const [, attrs = "", body = ""] of record.matchAll(
      /<(?:data|control)field\b([^>]*)>([\s\S]*?)<\/(?:data|control)field>/g,
    )) {
      const attr = (name: string) =>
        new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1] ?? "";
      const tag = attr("tag");
      fields.push({
        tag,
        ind: `${attr("ind1")}${attr("ind2")}`,
        subs: tag.startsWith("00")
          ? [["", unescapeXml(body)]]
          : [
              ...body.matchAll(
                /<subfield\b[^>]*\bcode="(.)"[^>]*>([^<]*)<\/subfield>/g,
              ),
            ].map(([, code = "", value = ""]) => [code, unescapeXml(value)]),
      });
    }
    const lists = fields.some(
      (f) =>
        f.tag === "020" &&
        toIsbn13(first(f, "a").trim().split(/\s/)[0] ?? "") === isbn13,
    );
    if (lists) return fromMarc(fields).found;
  }
  return null;
}

export interface MarcImport {
  drafts: DraftView[];
  /** Records left out, by their place in the file (from 1), and why. */
  skipped: { record: number; title: string | null; reason: string }[];
}

/** Staff: drafts from a MARC file. Nothing reaches the catalogue until each one is checked and filed. */
export async function importMarc(
  db: Db,
  actor: Actor,
  input: { bytes: Uint8Array; now?: Date },
): Promise<MarcImport> {
  requireStaff(actor);
  if (input.bytes.length === 0 || input.bytes.length > MARC_MAX_BYTES)
    throw new DomainError(
      "validation_failed",
      "Choose a MARC file of up to 1 MB.",
    );
  const records = parseMarc(input.bytes);
  if (records.length > MARC_MAX_RECORDS)
    throw new DomainError(
      "validation_failed",
      `Import up to ${MARC_MAX_RECORDS} records at a time.`,
    );
  if (!records.some((r) => "fields" in r))
    throw new DomainError(
      "validation_failed",
      records.length === 1 && records[0] && "problem" in records[0]
        ? `No MARC records could be read. ${records[0].problem}`
        : "No MARC records could be read in that file.",
    );

  const drafts = new Map<string, DraftView>();
  const skipped: MarcImport["skipped"] = [];
  for (const [i, r] of records.entries()) {
    const skip = (title: string | null, reason: string) =>
      skipped.push({ record: i + 1, title, reason });
    if ("problem" in r) {
      skip(null, r.problem);
      continue;
    }
    const { isbn13, found } = fromMarc(r.fields);
    const title = cleanText(found.title, 120) || null;
    if (!title) skip(null, "It has no title.");
    else if (!isbn13) skip(title, "It has no valid ISBN.");
    else if (drafts.has(isbn13)) skip(title, "Its ISBN is in the file twice.");
    else
      try {
        const d = await createDraft(db, actor, {
          isbn: isbn13,
          lookup: async () => found,
          source: "marc",
          ...(input.now ? { now: input.now } : {}),
        });
        drafts.set(isbn13, d);
      } catch (e) {
        if (!isDomainError(e)) throw e;
        skip(title, e.message);
      }
  }
  await audit(db, actor, "marc_imported", "catalog_draft", actor.libraryId, {
    drafts: drafts.size,
    skipped: skipped.length,
  });
  return { drafts: [...drafts.values()], skipped };
}

// ---------- Writing ----------

type Edition = typeof edition.$inferSelect;
type Copy = Pick<typeof copy.$inferSelect, "accessionNo" | "barcode" | "shelf">;

const encoder = new TextEncoder();

/** One record: leader, directory, then the fields. */
export function writeMarc(
  fields: [tag: string, body: string][],
): Uint8Array<ArrayBuffer> {
  const bodies = fields.map(([, b]) => encoder.encode(`${b}\x1e`));
  let at = 0;
  const directory = fields
    .map(([tag], i) => {
      const length = (bodies[i] as Uint8Array).length;
      if (length > 9999) throw new Error(`MARC field ${tag} is too long`);
      const entry = `${tag}${String(length).padStart(4, "0")}${String(at).padStart(5, "0")}`;
      at += length;
      return entry;
    })
    .join("");
  const base = 24 + directory.length + 1;
  const total = base + at + 1;
  if (total > 99_999) throw new Error("MARC record is too long");
  // n: new, a: text, m: a book, a: UTF-8, u: cataloguing rules unknown.
  const leader = `${String(total).padStart(5, "0")}nam a22${String(base).padStart(5, "0")} u 4500`;
  const out = new Uint8Array(total);
  out.set(encoder.encode(`${leader}${directory}\x1e`));
  let offset = base;
  for (const b of bodies) {
    out.set(b, offset);
    offset += b.length;
  }
  out[total - 1] = RECORD_END;
  return out;
}

export function editionToMarc(
  e: Edition,
  copies: Copy[],
): Uint8Array<ArrayBuffer> {
  // Subfields; the separators themselves can't appear inside a value.
  const data = (ind: string, ...subs: [string, string | null | undefined][]) =>
    ind +
    subs
      .filter(([, v]) => v)
      .map(([c, v]) => `${SUBFIELD}${c}${cleanText(v, 1000)}`)
      .join("");
  const year = e.year ? String(e.year).padStart(4, "0") : null;
  const entered = e.createdAt.toISOString().slice(2, 10).replaceAll("-", "");
  const language = TO_MARC[e.language] ?? e.language;
  // 40 fixed characters: date entered, publication year, place unknown, language at 35.
  const fixed = `${entered}${year ? `s${year}` : "nuuuu"}    xx ${" ".repeat(17)}${/^[a-z]{3}$/.test(language) ? language : "und"} d`;
  const [main, ...others] = e.authors;
  const fields: [string, string][] = [
    ["001", e.id],
    ["008", fixed],
  ];
  if (e.isbn13) fields.push(["020", data("  ", ["a", e.isbn13])]);
  if (e.callNumberClass)
    fields.push(["082", data("04", ["a", e.callNumberClass])]);
  // First indicator 0: names are kept in direct order, and guessing the surname would get some wrong.
  if (main) fields.push(["100", data("0 ", ["a", main])]);
  fields.push([
    "245",
    data(main ? "10" : "00", ["a", e.title], ["b", e.subtitle]),
  ]);
  if (e.publisher || year)
    fields.push(["264", data(" 1", ["b", e.publisher], ["c", year])]);
  if (e.pages) fields.push(["300", data("  ", ["a", `${e.pages} pages`])]);
  for (const s of e.subjects) fields.push(["650", data(" 4", ["a", s])]);
  for (const a of others) fields.push(["700", data("0 ", ["a", a])]);
  for (const c of copies)
    fields.push([
      "852",
      data(
        "1 ",
        ["b", c.shelf],
        ["h", e.callNumberClass],
        ["i", e.callNumberCutter],
        ["p", c.barcode],
      ),
    ]);
  return writeMarc(fields);
}

/** Staff: every edition with its copies, by title. No loans, holds or members. */
export async function exportMarc(
  db: Db,
  actor: Actor,
): Promise<{ records: number; bytes: Uint8Array<ArrayBuffer> }> {
  requireStaff(actor);
  const [editions, copies] = await Promise.all([
    db
      .select()
      .from(edition)
      .where(eq(edition.libraryId, actor.libraryId))
      .orderBy(asc(edition.title), asc(edition.id)),
    db
      .select()
      .from(copy)
      .where(eq(copy.libraryId, actor.libraryId))
      .orderBy(asc(copy.accessionNo)),
  ]);
  const byEdition = new Map<string, Copy[]>();
  for (const c of copies) {
    const list = byEdition.get(c.editionId);
    if (list) list.push(c);
    else byEdition.set(c.editionId, [c]);
  }
  const records = editions.map((e) =>
    editionToMarc(e, byEdition.get(e.id) ?? []),
  );
  const bytes = new Uint8Array(records.reduce((n, r) => n + r.length, 0));
  let at = 0;
  for (const r of records) {
    bytes.set(r, at);
    at += r.length;
  }
  return { records: records.length, bytes };
}
