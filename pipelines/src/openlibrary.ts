// Open Library facts for books we already hold. Pure parsing and matching, plus one polite client.
// Everything here is untrusted text: it is stripped, capped and matched strictly before it is stored.
import {
  getDefaultAutoSelectFamilyAttemptTimeout,
  setDefaultAutoSelectFamilyAttemptTimeout,
} from "node:net";

/** One search result, as `/search.json` returns it with our `fields`. */
export interface SearchDoc {
  key: string;
  title: string;
  subtitle?: string;
  author_name?: string[];
  cover_i?: number;
  subject?: string[];
  readinglog_count?: number;
  edition_count?: number;
}

export interface Facts {
  olWorkId: string;
  coverId: number | null;
  subjects: string[];
  popularity: number;
  description: string | null;
}

export const SEARCH_FIELDS =
  "key,title,subtitle,author_name,cover_i,subject,readinglog_count,edition_count";
const MAX_DESCRIPTION = 1200;
const MAX_SUBJECTS = 12;

/** Lower case, no accents or punctuation, no leading article: for comparing, never for display. */
export function plain(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

const surname = (author: string) => plain(author).split(" ").at(-1) ?? "";

/**
 * The work that is this book, or null. The title must be the same (a subtitle after a colon, dash or
 * bracket is allowed) and the first author's surname must appear. Among several, the most-read one.
 */
export function matchWork(
  book: { title: string; authors: string[] },
  docs: SearchDoc[],
): SearchDoc | null {
  const want = plain(book.title);
  const by = surname(book.authors[0] ?? "");
  if (!want || !by) return null;
  const fits = docs.filter((d) => {
    if (!/^\/works\/OL\d+W$/.test(d.key) || typeof d.title !== "string")
      return false;
    const main = d.title.split(/\s*[:([]\s*|\s+[-–—]\s+/)[0] ?? "";
    const full = `${d.title} ${d.subtitle ?? ""}`;
    if (![d.title, main, full].some((t) => plain(t) === want)) return false;
    return (d.author_name ?? []).some((a) => plain(a).split(" ").includes(by));
  });
  const rank = (d: SearchDoc) =>
    (d.readinglog_count ?? 0) * 10 + (d.edition_count ?? 0);
  return fits.sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

/** Plain text from a work's description: no markup, links or source notes, cut at a sentence. */
export function cleanDescription(raw: unknown): string | null {
  const value =
    typeof raw === "string"
      ? raw
      : raw && typeof raw === "object" && "value" in raw
        ? (raw as { value: unknown }).value
        : null;
  if (typeof value !== "string") return null;
  // A block quote is someone else's text about the book, not the book's own description.
  if (/^\s*>/.test(value)) return null;
  let s = (value.split(/\r?\n\s*-{3,}/)[0] ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\(?\[source\](\[\d+\]|\([^)]*\))?\)?\.?/gi, " ")
    .replace(/^\s*\[\d+\]:.*$/gm, " ")
    .replace(/\[([^\]]+)\](\([^)]*\)|\[[^\]]*\])/g, "$1")
    .replace(/\[\d+\]/g, "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s*--\s*(back cover|publisher.*|provided by.*)?\s*$/i, "")
    .replace(/[*_`]+|#(?!\d)/g, "")
    .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (/\s/.test(c) ? " " : ""))
    .replace(/\s+/g, " ")
    .trim();
  if (s.length > MAX_DESCRIPTION) {
    const cut = s.slice(0, MAX_DESCRIPTION);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "));
    s = end > MAX_DESCRIPTION / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
  }
  // Readers sometimes type a remark into this field; publishers start with a capital.
  return s.length >= 40 && !/^\p{Ll}/u.test(s) ? s : null;
}

/** Ours first, then theirs: no codes, lists, long strings, repeats or accented (non-English) headings. */
export function mergeSubjects(ours: string[], theirs: string[]): string[] {
  const out = [...ours];
  const seen = new Set(ours.map(plain));
  for (const raw of theirs) {
    if (out.length >= MAX_SUBJECTS) break;
    const s = raw
      .replace(/[\p{Cc}\p{Cf}]/gu, "")
      .replace(/(,| in) fiction$/i, "")
      .trim();
    const k = plain(s);
    if (
      s.length < 3 ||
      s.length > 40 ||
      seen.has(k) ||
      ["fiction", "literature", "english literature", "history"].includes(k) ||
      /[:=<>_[\]]|^fiction,|\d{3,}|--|,.*,| [-/] |\s{2}|[^ -~]/.test(s) ||
      /\b(accessible|protected daisy|in library|large type|reviewed|bestseller|nyt|open library|overdrive|general|classics?|textbooks?)\b/i.test(
        s,
      )
    )
      continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

export interface Client {
  search(book: { title: string; authors: string[] }): Promise<SearchDoc[]>;
  description(olWorkId: string): Promise<unknown>;
}

/** One request at a time, a second apart: Open Library's limit for clients that give no contact. */
export function openLibraryClient(contact?: string): Client {
  if (getDefaultAutoSelectFamilyAttemptTimeout() < 2000)
    setDefaultAutoSelectFamilyAttemptTimeout(2000);
  let next = 0;
  const get = async (path: string): Promise<unknown> => {
    for (let attempt = 1; ; attempt++) {
      const wait = next - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      next = Date.now() + 1050;
      try {
        const res = await fetch(`https://openlibrary.org${path}`, {
          headers: {
            "user-agent": `KoshaLibrary/0.1 (${contact || "catalogue enrichment"})`,
          },
          signal: AbortSignal.timeout(20_000),
        });
        if (res.ok) return await res.json();
        if (res.status === 404) return null;
        throw new Error(`Open Library answered ${res.status}`);
      } catch (err) {
        if (attempt === 3) throw err;
        next = Date.now() + attempt * 5000;
      }
    }
  };
  return {
    async search({ title, authors }) {
      const q = new URLSearchParams({
        // Open Library keeps subtitles apart, so search on the part before the colon.
        title: title.split(":")[0] ?? title,
        author: authors[0] ?? "",
        limit: "10",
        fields: SEARCH_FIELDS,
      });
      const r = (await get(`/search.json?${q}`)) as { docs?: unknown } | null;
      return Array.isArray(r?.docs) ? (r.docs as SearchDoc[]) : [];
    },
    async description(id) {
      const w = (await get(`/works/${id}.json`)) as {
        description?: unknown;
      } | null;
      return w?.description ?? null;
    },
  };
}
