// Waits in an answer, checked against the waits this turn's tools returned (spec §2: never invent
// a wait; demo waits are labelled).
//
// What counts as a wait:
// - any range of days: "9–16 days", "9-16 days", "9 to 16 days", "between 9 and 16 days",
//   "a 9–16 day wait" (with or without "about");
// - one number of days after wait wording: "wait 3 days", "waits of 3 days", "the wait is 3 days",
//   "waiting 3 days";
// - "about/around/roughly/in 3 days", unless the clause carries a specific non-wait marker:
//   "due in/on/within N days", "loan period", "a/the N-day loan", "keep it for/up to",
//   "within N days".
// What does not: those, or a number of days with no such wording ("a 14 days loan", "keep it 14 days").
// Number words ("nine days") are not read.

export interface ToolWait {
  low: number;
  high: number;
  isDemo: boolean;
}

export interface WaitMention {
  low: number;
  high: number;
}

const DAYS = "days?\\b";
const ABOUT = "(?:about|around|roughly|approximately)";
const WAIT = new RegExp(
  [
    `\\bbetween\\s+(\\d{1,3})\\s+and\\s+(\\d{1,3})\\s+${DAYS}`,
    `\\b(\\d{1,3})\\s*(?:–|—|-|to)\\s*(\\d{1,3})\\s*-?\\s*${DAYS}`,
    // Wait wording right before the number: always a wait.
    `\\bwait(?:s|ing)?(?:\\s+(?:of|is|time\\s+is|for))?\\s+(?:${ABOUT}\\s+)?(\\d{1,3})\\s+${DAYS}`,
    // "about 3 days", "in 3 days": a wait only in a clause that reads like one (see isSoftWait).
    `\\b(?:${ABOUT}|in)\\s+(?:${ABOUT}\\s+)?(\\d{1,3})\\s+${DAYS}`,
  ].join("|"),
  "gi",
);
const CLAUSE = /[.?!;,](?=\s|$)/;
// A day phrase is a wait unless its clause carries one of these specific non-wait markers.
const NOT_WAIT = [
  /\bdue\s+(?:in|on|within)\s+\d{1,3}\s+days?\b/i,
  /\bloan period\b/i,
  /\b(?:a|the)\s+\d{1,3}[- ]days?\s+loan\b/i,
  /\bkeep\s+it\s+(?:for|up to)\b/i,
  /\bwithin\s+\d{1,3}\s+days?\b/i,
];

function isSoftWait(clause: string): boolean {
  return !NOT_WAIT.some((re) => re.test(clause));
}

/** Every wait the text mentions, in order, as a range (one number is a range of one). */
export function mentionedWaits(text: string): WaitMention[] {
  const out: WaitMention[] = [];
  for (const clause of text.split(CLAUSE)) {
    for (const m of clause.matchAll(WAIT)) {
      if (m[1]) out.push({ low: Number(m[1]), high: Number(m[2]) });
      else if (m[3]) out.push({ low: Number(m[3]), high: Number(m[4]) });
      else if (m[5]) out.push({ low: Number(m[5]), high: Number(m[5]) });
      else if (isSoftWait(clause))
        out.push({ low: Number(m[6]), high: Number(m[6]) });
    }
  }
  return out;
}

/**
 * "fault" when the text writes a wait no tool returned this turn (or any wait when none was
 * returned); "needs-demo-note" when every wait is real but a demo one goes unlabelled.
 */
export function checkWaits(
  text: string,
  waits: readonly ToolWait[],
): "ok" | "needs-demo-note" | "fault" {
  let demo = false;
  for (const m of mentionedWaits(text)) {
    const match = waits.find((w) => w.low === m.low && w.high === m.high);
    if (!match) return "fault";
    if (match.isDemo) demo = true;
  }
  return demo && !/\bdemo\b/i.test(text) ? "needs-demo-note" : "ok";
}
