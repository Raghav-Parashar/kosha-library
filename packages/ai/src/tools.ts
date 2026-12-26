// The librarian's tools (spec §3). None takes a user or member id: the server binds them to the
// session's actor. Results reach the model as delimited data built from an allow-list of fields.
import { tool } from "ai";
import { z } from "zod";
import { asToolData, cleanText, LIMITS } from "./sanitise";
import { WORK_ID } from "./tokens";
import type { BookCard, LibrarianTools, Proposal } from "./types";
import type { ToolWait } from "./waits";

export const MAX_TOOL_CALLS = 4;
/** Search results the model sees; the rest stay in the turn's cards. Keeps input tokens down. */
export const MAX_SEARCH_FOR_MODEL = 5;

/** Enough to say what a book is about; a whole blurb only spends tokens. */
const DESCRIPTION_FOR_MODEL = 500;

export interface TurnState {
  /** Works returned by tools this turn, by work id: the only ids a token may name. */
  cards: Map<string, BookCard>;
  proposals: Proposal[];
  calls: number;
  /** Local dates (YYYY-MM-DD) tools returned this turn: see dateAllowed. */
  dates: Set<string>;
  /**
   * Dates the member wrote in this turn's message, as dateKey: the answer may echo each one only
   * exactly as written (with the same year, or with no year when the member gave none).
   */
  echoDates: Set<string>;
  /** Works propose_hold refused because the member already holds or has them on loan. */
  standing: Map<string, "held" | "on_loan">;
  /** Waits tools returned this turn: the only waits an answer may give. */
  waits: ToolWait[];
  /** A tool looked at, or acted for, this member: the answer is theirs alone. */
  personal: boolean;
}

export function newTurnState(): TurnState {
  return {
    cards: new Map(),
    proposals: [],
    calls: 0,
    dates: new Set(),
    echoDates: new Set(),
    waits: [],
    standing: new Map(),
    personal: false,
  };
}

/** What the model hears when the member already has the book (no slip is made). */
const ALREADY = {
  already_held:
    "The member already has an open hold on this book. No slip was made.",
  already_on_loan:
    "The member already has this book on loan. No slip was made.",
} as const;

function forModel(c: BookCard) {
  return {
    id: c.workId,
    title: cleanText(c.title, LIMITS.title),
    author: cleanText(c.authorLine, LIMITS.title),
    year: c.year,
    callNumber: c.callNumber,
    copies: c.availability.copies,
    onShelf: c.availability.available,
    waiting: c.availability.holdsWaiting,
  };
}

const WorkIdInput = z.object({
  workId: z
    .string()
    .regex(WORK_ID)
    .describe("A book id from a search result, e.g. kosha:clean-code"),
});

export function librarianToolSet(tools: LibrarianTools, state: TurnState) {
  async function guard(
    name: string,
    run: () => Promise<unknown>,
  ): Promise<string> {
    if (state.calls >= MAX_TOOL_CALLS)
      return asToolData(name, {
        error: "Tool limit reached for this answer. Answer with what you have.",
      });
    state.calls++;
    try {
      return asToolData(name, await run());
    } catch {
      return asToolData(name, { error: "That lookup failed." });
    }
  }
  const remember = (cards: BookCard[]) => {
    for (const c of cards) state.cards.set(c.workId, c);
    return cards.map(forModel);
  };

  return {
    search_catalog: tool({
      description: "Search the catalogue by title, author or subject.",
      inputSchema: z.object({ query: z.string().min(1).max(200) }),
      execute: ({ query }) =>
        guard("search_catalog", async () =>
          remember(await tools.searchCatalog(query, 8)).slice(
            0,
            MAX_SEARCH_FOR_MODEL,
          ),
        ),
    }),
    get_work: tool({
      description: "What a book is about: subjects and a description.",
      inputSchema: WorkIdInput,
      execute: ({ workId }) =>
        guard("get_work", async () => {
          const d = await tools.getWork(workId);
          if (!d) return { error: "This library doesn't hold that book." };
          const [base] = remember([d.card]);
          return {
            ...base,
            subjects: d.subjects
              .slice(0, 8)
              .map((s) => cleanText(s, LIMITS.title)),
            description: d.description
              ? cleanText(d.description, DESCRIPTION_FOR_MODEL)
              : null,
          };
        }),
    }),
    similar_works: tool({
      description: "Books in this library like one a search returned.",
      inputSchema: WorkIdInput,
      execute: ({ workId }) =>
        guard("similar_works", async () => {
          const found = await tools.similarWorks(workId, MAX_SEARCH_FOR_MODEL);
          const books = remember(found.map((f) => f.card));
          return found.map((f, i) => ({
            ...books[i],
            sameAuthor: f.sameAuthor,
            sharedSubjects: f.sharedSubjects
              .slice(0, 4)
              .map((s) => cleanText(s, LIMITS.title)),
            ...(f.borrowedTogether ? { oftenBorrowedTogether: true } : {}),
          }));
        }),
    }),
    check_availability: tool({
      description: "Copies on the shelf and the wait for a new hold.",
      inputSchema: WorkIdInput,
      execute: ({ workId }) =>
        guard("check_availability", async () => {
          const d = await tools.getWork(workId);
          if (!d) return { error: "This library doesn't hold that book." };
          const [base] = remember([d.card]);
          if (d.wait)
            state.waits.push({
              low: d.wait.lowDays,
              high: d.wait.highDays,
              isDemo: d.wait.isDemo,
            });
          return {
            ...base,
            waitForNewHold: d.wait
              ? {
                  aboutDays: `${d.wait.lowDays}-${d.wait.highDays}`,
                  estimate: true,
                  demo: d.wait.isDemo,
                }
              : null,
          };
        }),
    }),
    my_loans: tool({
      description: "The member's loans, with refs for propose_renewal.",
      inputSchema: z.object({}),
      execute: () =>
        guard("my_loans", async () => {
          state.personal = true;
          const loans = await tools.myLoans();
          remember(loans.map((l) => l.card));
          for (const l of loans) state.dates.add(l.dueDate);
          return loans.map((l) => ({
            ref: l.ref,
            id: l.card.workId,
            title: cleanText(l.card.title, LIMITS.title),
            due: l.dueDate,
            overdue: l.overdue,
          }));
        }),
    }),
    propose_hold: tool({
      description: "Fill in a hold slip for the member to confirm.",
      inputSchema: WorkIdInput,
      execute: ({ workId }) =>
        guard("propose_hold", async () => {
          state.personal = true;
          const p = await tools.proposeHold(workId);
          if ("refused" in p) {
            state.standing.set(
              workId,
              p.refused === "already_held" ? "held" : "on_loan",
            );
            return { slipReady: false, reason: ALREADY[p.refused] };
          }
          state.proposals.push(p);
          return {
            slipReady: true,
            kind: "hold",
            title: cleanText(p.slip.title, LIMITS.title),
          };
        }),
    }),
    propose_renewal: tool({
      description: "Fill in a renewal slip for the member to confirm.",
      inputSchema: z.object({ loanRef: z.string().regex(/^L\d{1,2}$/) }),
      execute: ({ loanRef }) =>
        guard("propose_renewal", async () => {
          state.personal = true;
          const p = await tools.proposeRenewal(loanRef);
          state.proposals.push(p);
          return {
            slipReady: true,
            kind: "renew",
            title: cleanText(p.slip.title, LIMITS.title),
          };
        }),
    }),
  };
}
