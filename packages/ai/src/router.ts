// Rules-first intent routing (spec §7 step 1). No model is used to route in this step.
import type { Intent } from "./types";

export interface Route {
  intent: Intent;
  /**
   * What to look up, with the asking words trimmed off. For opening, the day asked about ("tomorrow",
   * "sunday" or ""). Empty for general and for the member's own records.
   */
  query: string;
  /** "Who wrote Godaan?": the author is the answer, not the shelf. */
  author?: true;
}

const DAY =
  "today|tomorrow|now|sunday|monday|tuesday|wednesday|thursday|friday|saturday";

/**
 * Questions the library's own records answer in full. Asked before the rules below, and never put to
 * a model. Each needs its own phrasing, so that a title ("A Fine Balance", "Open") is still a title.
 */
const FACTS: [Intent, RegExp][] = [
  [
    "rules",
    /\bhow (many|long)\b.*\b(can|may|could|do) i (borrow|keep|renew|have|take|hold|reserve)\b|\b(borrowing|loan|lending|library|renewal) (rules?|limits?|period|policy)\b|\bhow much (is|are) (the |a )?(late )?(fines?|fees?)\b|\b(fines?|fees?) (a|per) day\b/i,
  ],
  [
    "my_fines",
    /\b(my|any|what|which|unpaid|outstanding|pay)\s+(open |unpaid |late |outstanding )*(fines|late fees|dues)\b|\bdo i owe\b|\bi owe\b/i,
  ],
  [
    "my_holds",
    /\bmy (holds?|reservations?)\b(?! on\b)|\b(holds|reservations) (do )?i have\b|\b(anything|books?) (is |are )?(ready|waiting) (for me|to collect|to pick up|for pick ?up)\b/i,
  ],
  [
    "opening",
    new RegExp(
      "\\b(is|will|when is|when does|does) (the |this |your )?library\\b.*\\b(open|opens|close|closed|closes)\\b" +
        "|\\b(are|will|do) you (be )?(open|close|closed)\\b" +
        "|\\b(library|opening|closing|working) (hours|times?|timings?|days?|holidays?)\\b" +
        `|\\b(open|closed) (on )?(${DAY})\\b`,
      "i",
    ),
  ],
];

/** Answered from records by fixed wording, whether or not a model is there. */
export const FACT_INTENTS: ReadonlySet<Intent> = new Set(
  FACTS.map(([intent]) => intent),
);

const AUTHOR =
  /^\s*who (wrote|is the (author|writer) of|('s|’s) the author of)\s+/i;

const RULES: [Intent, RegExp][] = [
  ["renew", /\b(renew|extend)\b/i],
  [
    "my_loans",
    /\b(my (loans|books|shelf)|what(['’]?s| is)? due|due (soon|this week|today|tomorrow)|what do i have|have i (got|borrowed))\b/i,
  ],
  ["hold", /\b(hold|reserve|keep (it|one|a copy) for me)\b/i],
  [
    "availability",
    /^\s*where( is|['’]s| are| can i (find|get)| do i (find|get))\b|\b(available|on the shelf|in stock|is there a copy|can i borrow|wait(list|ing)?\b|how long)\b/i,
  ],
  [
    "recommend",
    /\b(something like|similar to|recommend|suggest|what should i read|if i (liked|loved|enjoyed))\b/i,
  ],
  [
    "find",
    /\b(do you have|find|looking for|search|(books?|anything) (on|about|by))\b/i,
  ],
];

const LEAD = new Set(
  "please kosha my hi hey can could would will you i i'd id want like to me a an any some is are there do does have has got find search for looking show get place put hold holds on reserve renew extend recommend suggest something anything where books book copy copies of similar what should read if liked loved enjoyed about by how long the wait waiting is".split(
    " ",
  ),
);
const TRAIL = new Set(
  "please available now right on the shelf in stock for me today again thanks thank you what should i read next book books novel novels".split(
    " ",
  ),
);
// "the" is in LEAD only as part of "the wait"/"the shelf"; keep a title's own leading "The".
const KEEP_LEADING_THE = /^(the)\s+(?!wait|shelf)/i;
// "… for my 12 year old cousin": who the book is for is not part of what to look up.
const PURPOSE = /\s+for\s+(my|a|an|his|her|our|their|your|the)\b.*$/i;

// Sentences end at ? or !, or at a full stop after a word of three or more letters (not an initial,
// "Mr." or "Mrs.") when the next word starts with a capital.
const SENTENCE =
  /(?<=[?!])\s+|(?<=\b(?!(?:Mrs|Mme|Prof|Rev|Vol|Gen|Col|Sgt|Capt)\.)[A-Za-z]{3,}\.)\s+(?=[A-Z])/;

/** The query comes from the first sentence that leaves one ("Is X available? Can you hold it?"). */
function trimQuery(message: string): string {
  for (const sentence of message.split(SENTENCE)) {
    // If the cut leaves nothing ("Is there a wait for the …"), the "for" was not a purpose clause.
    const query =
      trimWords(sentence.replace(PURPOSE, "")) || trimWords(sentence);
    if (query) return query;
  }
  return "";
}

function trimWords(message: string): string {
  const words = message
    .replace(/[?!.,"“”]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  let start = 0;
  while (start < words.length) {
    const rest = words.slice(start).join(" ");
    if (KEEP_LEADING_THE.test(rest)) break;
    if (!LEAD.has((words[start] as string).toLowerCase())) break;
    start++;
  }
  let end = words.length;
  while (end > start && TRAIL.has((words[end - 1] as string).toLowerCase()))
    end--;
  return words.slice(start, end).join(" ");
}

export function routeMessage(message: string): Route {
  if (AUTHOR.test(message)) {
    const query = trimQuery(message.replace(AUTHOR, ""));
    if (query) return { intent: "find", query, author: true };
  }
  for (const [intent, re] of FACTS) {
    if (!re.test(message)) continue;
    const day =
      intent === "opening"
        ? message.match(new RegExp(`\\b(${DAY})\\b`, "i"))?.[0].toLowerCase()
        : undefined;
    return { intent, query: day ?? "" };
  }
  for (const [intent, re] of RULES) {
    if (re.test(message)) {
      return { intent, query: intent === "my_loans" ? "" : trimQuery(message) };
    }
  }
  const query = trimQuery(message);
  const words = query.split(" ").filter(Boolean).length;
  if (query && words <= 6 && !/^(hello|hi|hey|thanks|thank you)$/i.test(query))
    return { intent: "find", query };
  return { intent: "general", query: "" };
}
