// Day-month mentions in an answer, checked against the dates this turn's tools returned
// (spec §2: never invent dates). Wait estimates are in days ("about 9–16 days"), never dates.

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
const DATE = new RegExp(
  [
    "\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b", // 2026-12-10
    `\\b(\\d{1,2})${ORDINAL}\\s+(?:of\\s+)?${MONTH}(?![a-z])`, // 10 Dec, 10th of December
    `\\b${MONTH}\\s+(\\d{1,2})${ORDINAL}(?![\\d])`, // Dec 10, December 10th
  ].join("|"),
  "g",
);

const key = (month: number, day: number) => `${month}-${day}`;
const monthOf = (name: string) =>
  MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** "2026-12-10" → "12-10": the day and month of a local date. */
export function dayKey(localDate: string): string {
  const [, m, d] = localDate.split("-").map(Number);
  return key(m ?? 0, d ?? 0);
}

/** Every day-month the text mentions, as dayKey values, in order. */
export function mentionedDays(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(DATE)) {
    const [month, day] = m[1]
      ? [Number(m[2]), Number(m[3])]
      : m[4]
        ? [monthOf(m[5] as string), Number(m[4])]
        : [monthOf(m[6] as string), Number(m[7])];
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31)
      out.push(key(month, day));
  }
  return out;
}
