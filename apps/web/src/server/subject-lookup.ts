// Subject headings from the Library of Congress's authority service, id.loc.gov (free, no key).
// Server-only. It knows both the headings and the words that lead to them ("Movies" → "Motion pictures").
import type { SubjectLookup } from "@kosha/core";

const TIMEOUT_MS = 4000;

/** Headings are matched letter for letter, and most are in sentence case: "Artificial intelligence". */
function spellings(subject: string): string[] {
  const s = subject.trim();
  const sentence = s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  return [...new Set([s, sentence])];
}

export const subjectLookup: SubjectLookup = async (subject) => {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  for (const label of spellings(subject)) {
    const res = await fetch(
      `https://id.loc.gov/authorities/subjects/label/${encodeURIComponent(label)}`,
      {
        // The answer is in the redirect's headers; the page it leads to isn't needed.
        redirect: "manual",
        headers: { "user-agent": "library-catalogue/1.0" },
        signal,
      },
    );
    await res.body?.cancel();
    if (res.status === 404) continue;
    const heading = res.headers.get("x-preflabel-encoded");
    if (res.status < 300 || res.status >= 400 || !heading)
      throw new Error(`id.loc.gov answered ${res.status}`);
    return decodeURIComponent(heading);
  }
  return null;
};
