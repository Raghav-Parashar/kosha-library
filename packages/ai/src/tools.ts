// The librarian's tools (spec §3). None takes a user or member id: the server binds them to the
// session's actor. Results reach the model as delimited data built from an allow-list of fields.
import { tool } from "ai";
import { z } from "zod";
import { asToolData, cleanText, LIMITS } from "./sanitise";
import { WORK_ID } from "./tokens";
import type { BookCard, LibrarianTools, Proposal } from "./types";

export const MAX_TOOL_CALLS = 4;

export interface TurnState {
  /** Works returned by tools this turn, by work id: the only ids a token may name. */
  cards: Map<string, BookCard>;
  proposals: Proposal[];
  calls: number;
}

export function newTurnState(): TurnState {
  return { cards: new Map(), proposals: [], calls: 0 };
}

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
      description:
        "Search this library's catalogue by title, author or subject. Returns up to 8 books with ids and availability.",
      inputSchema: z.object({ query: z.string().min(1).max(200) }),
      execute: ({ query }) =>
        guard("search_catalog", async () =>
          remember(await tools.searchCatalog(query, 8)),
        ),
    }),
    get_work: tool({
      description: "Subjects and a short description of one book, by id.",
      inputSchema: WorkIdInput,
      execute: ({ workId }) =>
        guard("get_work", async () => {
          const d = await tools.getWork(workId);
          if (!d) return { error: "This library doesn't hold that book." };
          const [base] = remember([d.card]);
          return {
            ...base,
            subjects: d.subjects.slice(0, 8).map((s) => cleanText(s, 80)),
            description: cleanText(d.description, LIMITS.description),
          };
        }),
    }),
    check_availability: tool({
      description:
        "Copies on the shelf, holds waiting, and the estimated wait for a new hold, for one book by id.",
      inputSchema: WorkIdInput,
      execute: ({ workId }) =>
        guard("check_availability", async () => {
          const d = await tools.getWork(workId);
          if (!d) return { error: "This library doesn't hold that book." };
          const [base] = remember([d.card]);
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
      description:
        "The signed-in member's current loans with due dates. Each has a ref (L1, L2…) for propose_renewal.",
      inputSchema: z.object({}),
      execute: () =>
        guard("my_loans", async () => {
          const loans = await tools.myLoans();
          remember(loans.map((l) => l.card));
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
      description:
        "Fill in a hold slip for one book. The member sees the slip and decides; nothing is placed until they confirm.",
      inputSchema: WorkIdInput,
      execute: ({ workId }) =>
        guard("propose_hold", async () => {
          const p = await tools.proposeHold(workId);
          state.proposals.push(p);
          return {
            slipReady: true,
            kind: "hold",
            title: cleanText(p.slip.title, LIMITS.title),
          };
        }),
    }),
    propose_renewal: tool({
      description:
        "Fill in a renewal slip for one of the member's loans, by its ref from my_loans. Nothing changes until they confirm.",
      inputSchema: z.object({ loanRef: z.string().regex(/^L\d{1,2}$/) }),
      execute: ({ loanRef }) =>
        guard("propose_renewal", async () => {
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
