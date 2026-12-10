// Waits in an answer, checked against the waits this turn's tools returned (spec §2: never invent
// a wait; demo waits are labelled).
//
// What counts as a wait:
// - any range of days: "9–16 days", "9-16 days", "9 to 16 days", "between 9 and 16 days",
//   "a 9–16 day wait" (with or without "about");
// - one number of days after wait wording: "wait 3 days", "waits of 3 days", "the wait is 3 days",
//   "waiting 3 days";
// - "about/around/roughly/in 3 days" in a clause that has wait wording (wait, queue, line, hold,
//   until/before a copy), or in one with none of the other-days words below.
// What does not: "due in 3 days", "the loan period is about 14 days", "collect it in 7 days",
//   or a number of days with no such wording ("a 14 days loan", "keep it 14 days").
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
const CLAUSE = /[.?!;,](?=\s|$)|\s-\s/;
// Wait wording nearby makes "about 3 days" a wait. "Due in 3 days" and "the loan period" never
// are; nor are collect/keep phrases unless wait wording is also there.
const WAITY =
  /\b(?:wait(?:s|ing|ed)?|queue|line|holds?|until a copy|before a copy)\b/i;
const NOT_WAIT = /\bdue\b|\bloan period\b/i;
const OTHER_DAYS = /\b(?:collect|pick(?:ed)? up|pickup|loans?|keep)\b/i;

function isSoftWait(clause: string): boolean {
  if (NOT_WAIT.test(clause)) return false;
  return WAITY.test(clause) || !OTHER_DAYS.test(clause);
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
