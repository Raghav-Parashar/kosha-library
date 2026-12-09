import type { RecommendedEdition } from "@kosha/core";

/** Serialisable data for the Home room (dates as ISO strings). */
export interface HomeData {
  now: string;
  timezone: string;
  libraryName: string;
  firstName: string;
  loans: HomeLoan[];
  holds: HomeHold[];
  recommendations:
    | { kind: "because"; anchorTitle: string; items: RecommendedEdition[] }
    | { kind: "popular"; items: RecommendedEdition[] };
}

export interface HomeLoan {
  id: string;
  title: string;
  authorLine: string;
  accessionNo: string;
  dueAt: string;
  /** Due date in the library's zone, YYYY-MM-DD. */
  dueDate: string;
  isOverdue: boolean;
  renewals: number;
  accruedFinePaise: number;
}

export interface HomeHold {
  id: string;
  status: "waiting" | "ready" | "fulfilled" | "expired" | "cancelled";
  title: string;
  authorLine: string;
  pickupShelf: string | null;
  readyUntil: string | null;
  position: number | null;
  /** Estimate only. */
  waitDays: number | null;
  waitIsDemo: boolean;
}
