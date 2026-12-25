// Where a scanned ISBN is looked up: Open Library, then the Library of Congress. Server-only, free, no
// keys. (Google Books, the spec's third source, allows no requests without a key as of 2026-12-25.)
import { fromMarcXml, type IsbnLookup } from "@kosha/core";
import { openLibraryLookup } from "./openlibrary";

const TIMEOUT_MS = 4000;
const MAX_BYTES = 500_000;

/**
 * The Library of Congress's SRU service. It speaks plain HTTP only, so a reply could be altered on the
 * way: like every lookup it only fills a draft, which core cleans and a librarian checks.
 */
export const locLookup: IsbnLookup = async (isbn13) => {
  const query = new URLSearchParams({
    version: "1.1",
    operation: "searchRetrieve",
    query: `bath.isbn=${isbn13}`,
    maximumRecords: "3",
    recordSchema: "marcxml",
  });
  const res = await fetch(`http://lx2.loc.gov:210/lcdb?${query}`, {
    headers: { "user-agent": "KoshaLibrary/0.1 (catalogue drafts)" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const xml = await res.text();
  return xml.length > MAX_BYTES ? null : fromMarcXml(xml, isbn13);
};

/** Asks each catalogue in turn; one that fails or knows no title passes the question on. */
export function firstFound(
  sources: ["openlibrary" | "loc", IsbnLookup][],
): IsbnLookup {
  return async (isbn13) => {
    for (const [source, lookup] of sources) {
      const found = await lookup(isbn13).catch(() => null);
      if (found?.title) return { ...found, source };
    }
    return null;
  };
}

export const isbnLookup = firstFound([
  ["openlibrary", openLibraryLookup],
  ["loc", locLookup],
]);
