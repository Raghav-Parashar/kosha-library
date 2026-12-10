// Waits in an answer, checked against the waits this turn's tools returned (spec §2: never invent
// a wait; demo waits are labelled).
//
// What counts as a wait:
// - any range of days: "9–16 days", "9-16 days", "9 to 16 days", "between 9 and 16 days",
//   "a 9–16 day wait" (with or without "about");
// - one number of days after wait wording: "about 3 days", "around 3 days", "roughly 3 days",
//   "in 3 days", "wait 3 days", "waits of 3 days", "the wait is 3 days", "waiting 3 days".
// What does not: a number of days with no such wording ("a 14 days loan", "keep it 14 days").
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
    `\\b(?:${ABOUT}|in|wait(?:s|ing)?(?:\\s+(?:of|is|time\\s+is|for))?)\\s+(?:${ABOUT}\\s+)?(\\d{1,3})\\s+${DAYS}`,
  ].join("|"),
  "gi",
);

/** Every wait the text mentions, in order, as a range (one number is a range of one). */
export function mentionedWaits(text: string): WaitMention[] {
  const out: WaitMention[] = [];
  for (const m of text.matchAll(WAIT)) {
    if (m[1]) out.push({ low: Number(m[1]), high: Number(m[2]) });
    else if (m[3]) out.push({ low: Number(m[3]), high: Number(m[4]) });
    else out.push({ low: Number(m[5]), high: Number(m[5]) });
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
