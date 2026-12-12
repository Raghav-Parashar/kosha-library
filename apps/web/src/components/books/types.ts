/** Availability as shown to people: always a dot plus a word, never colour alone. */
export type Availability = "on-shelf" | "waitlist" | "not-held" | "overdue";

/** What a spine, card or cover needs to draw one book. */
export interface ShelfBook {
  id: string;
  /** The work this copy belongs to; set, its spine links to the Book page. */
  workId?: string;
  title: string;
  author: string;
  /** Bookcloth colour. */
  cloth: string;
  /** Call number split as printed on a spine label: class, then cutter. */
  callNumber: { class: string; cutter: string };
  availability: Availability;
  /** The status in words, e.g. "2 on shelf · J-PB" or "3 waiting · ~9 days". */
  statusText: string;
  pages?: number;
}
