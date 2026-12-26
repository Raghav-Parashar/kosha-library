// The words staff see for age bands. A plain module, so server and client components can both read it.
import type { AgeBand } from "@kosha/core";

/** Who a book suits. Unmarked books are for adults' accounts only. */
export const SUITS: [AgeBand | "", string][] = [
  ["", "Not marked"],
  ["child", "Children and up"],
  ["teen", "Teens and up"],
  ["adult", "Adults only"],
];

/** Which books a member's account sees. */
export const READS_AS: [AgeBand, string][] = [
  ["child", "a child"],
  ["teen", "a teen"],
  ["adult", "an adult"],
];
