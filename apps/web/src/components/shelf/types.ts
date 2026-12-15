/** Serialisable data for My shelf (dates as ISO strings or library-local YYYY-MM-DD). */
export interface ShelfData {
  now: string;
  timezone: string;
  firstName: string;
  loans: ShelfLoan[];
  holds: ShelfHold[];
  history: { optedIn: boolean; items: ShelfLogEntry[] };
}

export interface ShelfLoan {
  id: string;
  workId: string;
  title: string;
  authorLine: string;
  accessionNo: string;
  /** Library-local due date, YYYY-MM-DD. */
  dueDate: string;
  isOverdue: boolean;
  renewals: number;
}

export interface ShelfHold {
  id: string;
  workId: string;
  title: string;
  authorLine: string;
  status: "waiting" | "ready";
  position: number | null;
  /** Estimate only; null when core has none. */
  wait: { lowDays: number; highDays: number; isDemo: boolean } | null;
  readyUntil: string | null;
  pickupShelf: string | null;
}

export interface ShelfLogEntry {
  workId: string;
  title: string;
  authorLine: string;
  /** Library-local dates, YYYY-MM-DD. */
  borrowed: string;
  returned: string;
}
