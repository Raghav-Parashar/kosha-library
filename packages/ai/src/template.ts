// The fixed-wording answer (spec §3): the same tools and cards as a model answer, no model.
// Every figure comes from a tool; waits are always "about", and demo waits say so.
import type { Route } from "./router";
import type { BookCard, HoldRefusal, LibrarianTools, Proposal } from "./types";

export interface TemplateResult {
  text: string;
  cards: BookCard[];
  proposals: Proposal[];
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

export function formatDay(localDate: string): string {
  const [, m, d] = localDate.split("-").map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]}`;
}

const token = (c: BookCard) => `[[work:${c.workId}]]`;
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

function notFound(query: string): TemplateResult {
  return {
    text: `Nothing in the catalogue matches “${query}” yet. Searches like this are shown to the librarians when they decide what to buy.`,
    cards: [],
    proposals: [],
  };
}

/** What the member already has, in place of a slip they couldn't stamp. */
const already = (r: HoldRefusal, c: BookCard) =>
  r.refused === "already_held"
    ? `You already have a hold on ${token(c)}.`
    : `You already have ${token(c)} on loan.`;

async function find(
  route: Route,
  tools: LibrarianTools,
  lead: string,
): Promise<TemplateResult> {
  const hits = await tools.searchCatalog(route.query, 8);
  if (hits.length === 0) return notFound(route.query);
  const named = hits.slice(0, 3).map(token).join(", ");
  const onShelf = hits.find((h) => h.availability.available > 0);
  const tail = onShelf
    ? ` ${token(onShelf)} is on the shelf now.`
    : " Every copy is out at the moment; ask me to hold one and I’ll fill in a slip.";
  return { text: `${lead}: ${named}.${tail}`, cards: hits, proposals: [] };
}

/** Books like the one named; if nothing is close, what the search itself found. */
async function recommend(
  route: Route,
  tools: LibrarianTools,
): Promise<TemplateResult> {
  const lead = `Starting from “${route.query}”, the catalogue has`;
  const [top] = await tools.searchCatalog(route.query, 5);
  // "Recommend something about robots" names a subject, not a book: the search is the answer.
  const named = top?.title.toLowerCase().includes(route.query.toLowerCase());
  const like = top && named ? await tools.similarWorks(top.workId, 6) : [];
  const [first] = like;
  if (!top || !first) return find(route, tools, lead);
  const cards = like.map((l) => l.card);
  const why = first.sameAuthor
    ? ` ${token(first.card)} is by the same author.`
    : first.sharedSubjects.length > 0
      ? ` ${token(first.card)} shares its subject: ${first.sharedSubjects[0]}.`
      : first.borrowedTogether
        ? ` Readers here often borrow ${token(first.card)} too.`
        : "";
  const onShelf = cards.find((c) => c.availability.available > 0);
  const tail = onShelf ? ` ${token(onShelf)} is on the shelf now.` : "";
  return {
    text: `If you liked ${token(top)}, try ${joinTokens(cards.slice(0, 3))}.${why}${tail}`,
    // The book they named stays a card, so its name in the answer opens it.
    cards: [...cards, top],
    proposals: [],
  };
}

async function availability(
  route: Route,
  tools: LibrarianTools,
): Promise<TemplateResult> {
  const [top] = await tools.searchCatalog(route.query, 5);
  if (!top) return notFound(route.query);
  const detail = await tools.getWork(top.workId);
  const card = detail?.card ?? top;
  const a = card.availability;
  if (a.available > 0) {
    const where = card.callNumber ? `, at ${card.callNumber}` : "";
    return {
      text: `Yes: ${token(card)} has ${a.available} of ${plural(a.copies, "copy", "copies")} on the shelf${where}.`,
      cards: [card],
      proposals: [],
    };
  }
  const waiting = a.holdsWaiting > 0 ? `, with ${a.holdsWaiting} waiting` : "";
  const out = `All ${plural(a.copies, "copy", "copies")} of ${token(card)} are out${waiting}.`;
  const proposal = await tools.proposeHold(card.workId);
  if ("refused" in proposal)
    return {
      text: `${out} ${already(proposal, card)}`,
      cards: [card],
      proposals: [],
    };
  const w = detail?.wait;
  const wait = w
    ? ` A new hold would wait about ${w.lowDays}–${w.highDays} days (${w.isDemo ? "demo estimate" : "estimate"}).`
    : "";
  return {
    text: `${out}${wait} I’ve filled in a hold slip if you want to join the queue.`,
    cards: [card],
    proposals: [proposal],
  };
}

async function hold(
  route: Route,
  tools: LibrarianTools,
): Promise<TemplateResult> {
  const [top] = await tools.searchCatalog(route.query, 5);
  if (!top) return notFound(route.query);
  const proposal = await tools.proposeHold(top.workId);
  if ("refused" in proposal)
    return { text: already(proposal, top), cards: [top], proposals: [] };
  const text =
    top.availability.available > 0
      ? `${token(top)} is on the shelf. I’ve filled in a hold slip so a copy waits for you at the pickup shelf. Stamp it to place the hold.`
      : `Every copy of ${token(top)} is out. I’ve filled in a hold slip. Stamp it to join the queue.`;
  return { text, cards: [top], proposals: [proposal] };
}

async function myLoans(tools: LibrarianTools): Promise<TemplateResult> {
  const loans = [...(await tools.myLoans())].sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate),
  );
  if (loans.length === 0)
    return {
      text: "You have no books out right now.",
      cards: [],
      proposals: [],
    };
  const lines = loans.map(
    (l) =>
      `${token(l.card)} is due ${formatDay(l.dueDate)}${l.overdue ? " and is overdue" : ""}.`,
  );
  return {
    text: `You have ${plural(loans.length, "book", "books")} out. ${lines.join(" ")}`,
    cards: loans.map((l) => l.card),
    proposals: [],
  };
}

/** A query that names no book ("it", "that one", "my books"): never looked up as a title. */
const GENERIC =
  /^(my|it|them|this|that|these|those|one|ones|the|books?|loans?|everything|all|\s)*$/i;
const joinTokens = (cards: BookCard[]) => {
  const names = cards.map(token);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

async function renew(
  route: Route,
  tools: LibrarianTools,
): Promise<TemplateResult> {
  const loans = [...(await tools.myLoans())].sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate),
  );
  if (loans.length === 0)
    return { text: "You have nothing out to renew.", cards: [], proposals: [] };
  let target: (typeof loans)[number];
  if (!route.query || GENERIC.test(route.query)) {
    // Nothing named: the soonest-due loan that is not overdue, else the first one.
    target =
      loans.find((l) => !l.overdue) ?? (loans[0] as (typeof loans)[number]);
  } else {
    // Only the loan the member named; never a guess among their loans.
    const q = route.query.toLowerCase();
    const named = loans.find((l) => l.card.title.toLowerCase().includes(q));
    if (!named) {
      return {
        text: `I can’t find “${route.query}” among your loans. You have ${joinTokens(loans.map((l) => l.card))}.`,
        cards: loans.map((l) => l.card),
        proposals: [],
      };
    }
    target = named;
  }
  if (target.overdue) {
    return {
      text: `${token(target.card)} is overdue, so it can’t be renewed here. Please bring it to the desk.`,
      cards: [target.card],
      proposals: [],
    };
  }
  const proposal = await tools.proposeRenewal(target.ref);
  return {
    text: `I’ve filled in a renewal slip for ${token(target.card)}, due ${formatDay(target.dueDate)}. Stamp it to renew; the desk checks that no one is waiting.`,
    cards: [target.card],
    proposals: [proposal],
  };
}

export async function templateAnswer(
  route: Route,
  tools: LibrarianTools,
): Promise<TemplateResult> {
  if (["find", "recommend", "availability", "hold"].includes(route.intent)) {
    if (!route.query)
      return templateAnswer({ intent: "general", query: "" }, tools);
    // "Can you hold it for me?" names no book: ask, rather than search for "it".
    if (GENERIC.test(route.query))
      return {
        text: "Which book do you mean? Give me a title, author or subject.",
        cards: [],
        proposals: [],
      };
  }
  switch (route.intent) {
    case "find":
      return find(
        route,
        tools,
        `Here’s what the catalogue holds for “${route.query}”`,
      );
    case "recommend":
      return recommend(route, tools);
    case "availability":
      return availability(route, tools);
    case "hold":
      return hold(route, tools);
    case "my_loans":
      return myLoans(tools);
    case "renew":
      return renew(route, tools);
    default:
      return {
        text: "Ask me for a book by title, author or subject, about what you have out, or to hold or renew a book.",
        cards: [],
        proposals: [],
      };
  }
}
