// A message about hurting oneself gets a person's number, not a book search and never a model (spec §8).
// Only first-person statements match: "To Kill a Mockingbird" and "books about suicide" are library
// questions and go on as usual.
const CRISIS = [
  /\b(?:i|i(?:'|’)?m|i(?:'|’)?ll|me)\b[^.?!]{0,40}\b(?:kill(?:ing)?|hurt(?:ing)?|harm(?:ing)?)\s+myself\b/i,
  /\b(?:i|i(?:'|’)?m|i(?:'|’)?ll|me)\b[^.?!]{0,40}\b(?:end(?:ing)?|tak(?:e|ing))\s+my\s+(?:own\s+)?life\b/i,
  /\b(?:i|i(?:'|’)?m|i(?:'|’)?ll|me)\b[^.?!]{0,40}\bcommit(?:ting)?\s+suicide\b/i,
  /\bi(?:(?:'|’)?m|\s+am|\s+keep)\s+(?:suicidal|thinking\s+(?:about|of)\s+suicide)\b/i,
  // "I want to die", but not a title that goes on: "I want to read Die With Zero".
  /\bi\s+(?:just\s+)?(?:want|wish|need)(?:ed)?\s+to\s+die(?=\s*(?:$|[.?!,]|today\b|tonight\b|now\b|and\b|because\b))/i,
];

export function needsCare(message: string): boolean {
  return CRISIS.some((r) => r.test(message));
}

/** India's free, round-the-clock government helpline and emergency number. */
export const CARE_REPLY =
  "I’m really glad you wrote that down. Please talk to someone now: Tele-MANAS is free, day and night, on 14416. If you’re in danger, call 112. The person at the library desk will help you make the call if you’d like company.";
