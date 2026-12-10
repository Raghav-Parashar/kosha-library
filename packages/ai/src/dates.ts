// Dates in an answer, checked against the dates this turn's tools returned and the dates the
// member wrote this turn (spec §2: never invent dates). Wait estimates are in days ("about 9–16
// days"), never dates; waits.ts checks those. Only capitalised, written-out forms and ISO dates
// are read: "13/12" or "dec 13" are not (a known gap, see the spec's residual risk).

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
// Capitalised only, so "you may 2…" is no date. Longer names first.
const MONTH =
  "(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\\.?";
const ORDINAL = "(?:st|nd|rd|th)?";
const YEAR = "(?:,?\\s+(\\d{4})\\b)?";
const DATE = new RegExp(
  [
    "\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b", // 2026-12-10
    `\\b(\\d{1,2})${ORDINAL}\\s+(?:of\\s+)?${MONTH}(?![a-z])${YEAR}`, // 10 Dec, 10th of December 2026
    `\\b${MONTH}\\s+(\\d{1,2})${ORDINAL}(?![\\d])${YEAR}`, // Dec 10, December 10th, 2026
  ].join("|"),
  "g",
);

/** A date as written: the year is null when the text gave none. */
export interface DateMention {
  year: number | null;
  month: number;
  day: number;
}

const monthOf = (name: string) =>
  MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
const pad = (n: number) => String(n).padStart(2, "0");
const yearOf = (s: string | undefined) => (s ? Number(s) : null);

/** Every date the text mentions, in order. */
export function mentionedDates(text: string): DateMention[] {
  const out: DateMention[] = [];
  for (const m of text.matchAll(DATE)) {
    const d: DateMention = m[1]
      ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
      : m[4]
        ? {
            year: yearOf(m[6]),
            month: monthOf(m[5] as string),
            day: Number(m[4]),
          }
        : {
            year: yearOf(m[9]),
            month: monthOf(m[7] as string),
            day: Number(m[8]),
          };
    if (d.month >= 1 && d.month <= 12 && d.day >= 1 && d.day <= 31) out.push(d);
  }
  return out;
}

/**
 * A date as an allow-list key: "2026-12-05" (a local date, as tools return them), or "--12-05"
 * (ISO 8601's day and month with no year) when the member wrote no year.
 */
export function dateKey(d: DateMention): string {
  return `${d.year === null ? "-" : d.year}-${pad(d.month)}-${pad(d.day)}`;
}

/**
 * True when a date in the answer names an allowed day. A written year must match; with no year,
 * the day and month must. A day the member wrote with no year may be echoed with any year.
 */
export function dateAllowed(
  d: DateMention,
  allowed: ReadonlySet<string>,
): boolean {
  const dayMonth = `-${pad(d.month)}-${pad(d.day)}`;
  if (allowed.has(`-${dayMonth}`)) return true;
  if (d.year !== null) return allowed.has(dateKey(d));
  for (const key of allowed) if (key.endsWith(dayMonth)) return true;
  return false;
}
