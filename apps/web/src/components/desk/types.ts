/** Serialisable data for the Command centre (staff only). */
export interface DeskData {
  now: string;
  timezone: string;
  firstName: string;
  libraryName: string;
  /** Figures from the shared demo library are labelled as demo data. */
  isDemo: boolean;
  kpis: DeskKpi[];
  buyNext: DeskBuyRow[];
  notFound: { query: string; searches: number }[];
  notFoundDays: number;
}

export interface DeskKpi {
  label: string;
  value: number;
  tone: "plain" | "overdue" | "waiting";
}

export interface DeskBuyRow {
  editionId: string;
  workId: string;
  title: string;
  authorLine: string;
  holds: number;
  copies: number;
  holdsPerCopy: number;
  suggestedCopies: number;
  onOrder: boolean;
}
