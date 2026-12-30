import type {
  BookCard,
  LibrarianTools,
  LibraryFacts,
  LoanLine,
  Proposal,
} from "../src/types";

export function card(
  slug: string,
  title: string,
  available: number,
  copies = 2,
  waiting = 0,
): BookCard {
  return {
    workId: `kosha:${slug}`,
    editionId: `ed-${slug}`,
    title,
    authorLine: "A. Author",
    year: 2020,
    callNumber: "823 ISH",
    isbn13: null,
    availability: {
      copies,
      available,
      onLoan: copies - available,
      onHoldShelf: 0,
      holdsWaiting: waiting,
    },
  };
}

export const KLARA = card("klara-and-the-sun", "Klara and the Sun", 0, 2, 3);
export const ROBOT = card("the-wild-robot", "The Wild Robot", 1);
export const CLEAN = card("clean-code", "Clean Code", 0, 1);
export const GODAAN = card("godaan", "Godaan", 0, 1);

export const LOANS: LoanLine[] = [
  { ref: "L1", dueDate: "2026-12-10", overdue: false, card: GODAAN },
  { ref: "L2", dueDate: "2026-12-13", overdue: false, card: CLEAN },
];

/** Thursday 24 December; closed from Friday to Sunday, and again on 1 January. */
export const FACTS: LibraryFacts = {
  today: "2026-12-24",
  closed: [
    { day: "2026-12-25", reason: "Christmas" },
    { day: "2026-12-26", reason: "Winter break" },
    { day: "2026-12-27", reason: "Winter break" },
    { day: "2027-01-01", reason: "New Year" },
  ],
  rules: {
    loanDays: 14,
    maxLoans: 4,
    maxRenewals: 2,
    maxHolds: 5,
    holdShelfDays: 3,
    finePerDayPaise: 200,
    graceDays: 1,
    fineCapPaise: 10000,
  },
};

export function fakeTools(over: Partial<LibrarianTools> = {}) {
  const calls: string[] = [];
  const books = [KLARA, ROBOT, CLEAN, GODAAN];
  const proposal = (kind: "hold" | "renew", title: string): Proposal => ({
    actionId: `act-${calls.length}`,
    kind,
    slip: { title, authorLine: "A. Author", fields: [["Call no.", "823 ISH"]] },
  });
  const tools: LibrarianTools = {
    async searchCatalog(query) {
      calls.push(`search:${query}`);
      const q = query.toLowerCase();
      return books.filter((b) => b.title.toLowerCase().includes(q));
    },
    async getWork(workId) {
      calls.push(`work:${workId}`);
      const c = books.find((b) => b.workId === workId);
      if (!c) return null;
      return {
        card: c,
        subjects: [],
        description: null,
        wait:
          c.availability.available > 0
            ? null
            : { lowDays: 9, highDays: 16, isDemo: true },
      };
    },
    async similarWorks(workId) {
      calls.push(`similar:${workId}`);
      return workId === ROBOT.workId
        ? [
            {
              card: KLARA,
              sameAuthor: false,
              sharedSubjects: ["Robots"],
              borrowedTogether: false,
            },
          ]
        : [];
    },
    async myLoans() {
      calls.push("loans");
      return LOANS;
    },
    async myHolds() {
      calls.push("holds");
      return [
        {
          card: ROBOT,
          ready: true,
          position: null,
          until: "2026-12-12",
          shelf: "H-2",
          wait: null,
        },
        {
          card: KLARA,
          ready: false,
          position: 3,
          until: null,
          shelf: null,
          wait: { lowDays: 9, highDays: 16, isDemo: true },
        },
      ];
    },
    async myFines() {
      calls.push("fines");
      return [
        { title: "Godaan", paise: 3600 },
        { title: "Emma", paise: 250 },
      ];
    },
    async libraryFacts() {
      calls.push("facts");
      return FACTS;
    },
    async proposeHold(workId) {
      calls.push(`hold:${workId}`);
      const c = books.find((b) => b.workId === workId);
      return proposal("hold", c?.title ?? "?");
    },
    async proposeRenewal(ref) {
      calls.push(`renew:${ref}`);
      const l = LOANS.find((x) => x.ref === ref);
      return proposal("renew", l?.card.title ?? "?");
    },
    ...over,
  };
  return { tools, calls };
}
