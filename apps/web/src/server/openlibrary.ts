// ISBN lookup against Open Library's free Books API (₹0, no key). Server-only. The reply is untrusted
// data: core cleans every field before it is stored. Any failure or slow reply means "found nothing",
// and the draft is filled in by hand.
import {
  getDefaultAutoSelectFamilyAttemptTimeout,
  setDefaultAutoSelectFamilyAttemptTimeout,
} from "node:net";
import type { IsbnLookup, LookupResult } from "@kosha/core";

const TIMEOUT_MS = 4000;

// Node gives each address only 250 ms before trying the next. On networks where IPv4 is reached
// through slower paths (NAT64, some campus links) every attempt is cut off and the lookup fails, as
// it did locally. Waiting up to 2 s per address only ever makes a connection more likely.
const ATTEMPT_MS = 2000;
if (getDefaultAutoSelectFamilyAttemptTimeout() < ATTEMPT_MS)
  setDefaultAutoSelectFamilyAttemptTimeout(ATTEMPT_MS);

interface OlBook {
  title?: unknown;
  subtitle?: unknown;
  authors?: { name?: unknown }[];
  publishers?: { name?: unknown }[];
  publish_date?: unknown;
  number_of_pages?: unknown;
  subjects?: { name?: unknown }[];
  cover?: { medium?: unknown };
  key?: unknown;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export const openLibraryLookup: IsbnLookup = async (isbn13) => {
  const url = `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn13}&jscmd=data&format=json`;
  const res = await fetch(url, {
    headers: { "user-agent": "KoshaLibrary/0.1 (catalogue drafts)" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as Record<string, OlBook>;
  const b = body[`ISBN:${isbn13}`];
  if (!b || !str(b.title)) return null;
  const year = Number(str(b.publish_date).match(/\d{4}/)?.[0]);
  const cover = Number(str(b.cover?.medium).match(/\/b\/id\/(\d+)-/)?.[1]);
  const edition = str(b.key).match(/OL\d+M/)?.[0] ?? null;
  const result: LookupResult = {
    title: str(b.title),
    subtitle: str(b.subtitle) || null,
    authors: (b.authors ?? []).map((a) => str(a.name)).filter(Boolean),
    publisher: str(b.publishers?.[0]?.name) || null,
    year: Number.isFinite(year) ? year : null,
    pages: typeof b.number_of_pages === "number" ? b.number_of_pages : null,
    subjects: (b.subjects ?? []).map((s) => str(s.name)).filter(Boolean),
    coverId: Number.isFinite(cover) ? cover : null,
    olEditionId: edition,
  };
  return result;
};
