// Shared shapes for the librarian. Nothing here can carry a member's name, email or id:
// the prompt is built only from these types (spec §3, PII firewall).

export type Intent =
  | "find"
  | "recommend"
  | "my_loans"
  | "availability"
  | "hold"
  | "renew"
  | "my_fines"
  | "my_holds"
  | "opening"
  | "rules"
  | "general";

export type Source = "claude" | "groq" | "gemini" | "cloudflare" | "template";

export interface Availability {
  copies: number;
  available: number;
  onLoan: number;
  onHoldShelf: number;
  holdsWaiting: number;
}

/** A book as the UI shows it. Built by the server from database rows, never by a model. */
export interface BookCard {
  workId: string;
  editionId: string;
  title: string;
  authorLine: string;
  year: number | null;
  callNumber: string | null;
  isbn13: string | null;
  availability: Availability;
}

export interface WaitRange {
  lowDays: number;
  highDays: number;
  isDemo: boolean;
}

export interface WorkDetail {
  card: BookCard;
  subjects: string[];
  description: string | null;
  /** What a new hold would wait. Null when a copy is on the shelf. */
  wait: WaitRange | null;
}

/** One of the member's current loans. `ref` (L1, L2…) stands in for the loan id. */
export interface LoanLine {
  ref: string;
  dueDate: string;
  overdue: boolean;
  card: BookCard;
}

export interface SlipData {
  title: string;
  authorLine: string;
  fields: [label: string, value: string][];
}

export interface Proposal {
  actionId: string;
  kind: "hold" | "renew";
  slip: SlipData;
}

/** No slip: the member already holds the book, or has it out. Not an error: the answer says so. */
export interface HoldRefusal {
  refused: "already_held" | "already_on_loan";
  title: string;
}

/** A held book close to one the member named, and what they share (all empty: alike in meaning). */
export interface SimilarBook {
  card: BookCard;
  sameAuthor: boolean;
  sharedSubjects: string[];
  /** Several of this library's readers borrowed both. */
  borrowedTogether: boolean;
}

/** One of the member's open holds. */
export interface HoldLine {
  card: BookCard;
  ready: boolean;
  /** Place in the queue while waiting. */
  position: number | null;
  /** Local date a ready copy is kept until, and the shelf it waits on. */
  until: string | null;
  shelf: string | null;
  wait: WaitRange | null;
}

export interface FineLine {
  title: string;
  paise: number;
}

/** Closed days from today on, and the rules for this member's kind of card. */
export interface LibraryFacts {
  today: string;
  closed: { day: string; reason: string }[];
  rules: {
    loanDays: number;
    maxLoans: number;
    maxRenewals: number;
    maxHolds: number;
    holdShelfDays: number;
    finePerDayPaise: number;
    graceDays: number;
    fineCapPaise: number;
  };
}

/** What the librarian may do in the library. The server implements it with the session's actor. */
export interface LibrarianTools {
  searchCatalog(query: string, limit: number): Promise<BookCard[]>;
  getWork(workId: string): Promise<WorkDetail | null>;
  similarWorks(workId: string, limit: number): Promise<SimilarBook[]>;
  myLoans(): Promise<LoanLine[]>;
  /** The three below answer from records alone; no model is offered them. */
  myHolds(): Promise<HoldLine[]>;
  myFines(): Promise<FineLine[]>;
  libraryFacts(): Promise<LibraryFacts>;
  /** A hold slip, or a refusal when the member already has an open hold or a loan of the work. */
  proposeHold(workId: string): Promise<Proposal | HoldRefusal>;
  proposeRenewal(loanRef: string): Promise<Proposal>;
}

export interface Turn {
  role: "member" | "librarian";
  text: string;
}

export type LibrarianEvent =
  | { type: "intent"; intent: Intent }
  | { type: "cards"; items: BookCard[] }
  | { type: "text"; delta: string }
  | { type: "proposal"; proposal: Proposal }
  | { type: "replace"; text: string }
  | { type: "error"; message: string }
  /** `cached`: an answer given before, checked against the shelves again. */
  | { type: "done"; source: Source; cached?: true };
