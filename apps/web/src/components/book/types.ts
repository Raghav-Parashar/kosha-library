import type { AgeBand, CopyLine, QueuePosition } from "@kosha/core";

export interface BookEdition {
  id: string;
  year: number | null;
  publisher: string | null;
  isbn13: string | null;
  callNumber: string | null;
  copies: number;
  available: number;
}

export interface BookWait {
  lowDays: number;
  highDays: number;
  isDemo: boolean;
}

export interface BookYou {
  hold: {
    id: string;
    status: "waiting" | "ready";
    position: number | null;
    readyUntil: string | null;
    pickupShelf: string | null;
    wait: BookWait | null;
  } | null;
  loan: {
    id: string;
    dueDate: string;
    isOverdue: boolean;
    renewals: number;
  } | null;
}

export interface BookData {
  workId: string;
  title: string;
  authorLine: string;
  cloth: string; // clothFor(workId)
  publisher: string | null; // from the edition shown first
  year: number | null;
  callNumber: string | null;
  isbn13: string | null;
  availability: {
    copies: number;
    available: number;
    onLoan: number;
    onHoldShelf: number;
    holdsWaiting: number;
  };
  holdEditionId: string | null; // edition a new hold goes on: one with a copy on the shelf, else most copies
  editions: BookEdition[];
  copies: CopyLine[];
  queue: { total: number; positions: QueuePosition[] };
  waitForNewHold: BookWait | null;
  discovery: { subjects: string[]; description: string | null } | null;
  signedIn: boolean;
  /** The library has demo readers to enter as. */
  demoSignIn: boolean;
  you: BookYou | null; // null when signed out
  staff: { ageBand: AgeBand | null } | null; // null unless library staff are asking
  timezone: string;
  now: string; // ISO instant the page was read, for due-date notes
  pickupShelf: string;
}
