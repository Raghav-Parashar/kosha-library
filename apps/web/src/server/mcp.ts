// The catalogue as an MCP server, for assistants outside Kosha. Read-only and public: the same facts
// the website shows without signing in, so an adult's view (readerBand of nobody). It takes no session and has no way to reach member data.
import { cleanText, LIMITS } from "@kosha/ai";
import {
  type EditionSummary,
  getWork,
  isDomainError,
  readerBand,
  searchCatalog,
  similarWorks,
} from "@kosha/core";
import { work } from "@kosha/db";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { ApiDeps } from "./api/context";
import { closeWorks } from "./semantic";

const MAX_RESULTS = 10;
const age = readerBand(null);
const WorkId = z
  .string()
  .min(1)
  .max(120)
  .describe("A workId returned by search_catalog");
const readOnly = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: false,
};

const book = (e: EditionSummary) => ({
  workId: e.workId,
  title: cleanText(e.title, LIMITS.title),
  authors: cleanText(e.authorLine, LIMITS.title),
  year: e.year,
  callNumber: e.callNumber,
  copies: e.availability.copies,
  onShelf: e.availability.available,
});

const reply = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});
const problem = (text: string) => ({
  content: [{ type: "text" as const, text }],
  isError: true,
});

/** A tool's own answer, or a plain refusal: internal errors never reach the caller. */
async function guarded(name: string, run: () => Promise<unknown>) {
  try {
    return reply(await run());
  } catch (err) {
    if (isDomainError(err) && err.code === "not_found")
      return problem("This library doesn't hold that book.");
    console.error("[mcp]", name, { name: (err as Error)?.name });
    return problem("The catalogue couldn't answer. Try again shortly.");
  }
}

function catalogueServer(deps: ApiDeps, libraryId: string): McpServer {
  const server = new McpServer({ name: "kosha-catalogue", version: "1.0.0" });

  server.registerTool(
    "search_catalog",
    {
      description:
        "Search the books this library holds, by title, author or subject.",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(200),
        limit: z.number().int().min(1).max(MAX_RESULTS).default(5),
      }),
      annotations: readOnly,
    },
    ({ query, limit }) =>
      guarded("search_catalog", async () => {
        const r = await searchCatalog(deps.db, {
          libraryId,
          q: query,
          age,
          limit,
          now: deps.now(),
          semantic: deps.semantic,
        });
        return { total: r.total, books: r.items.map(book) };
      }),
  );

  server.registerTool(
    "get_book",
    {
      description:
        "One book: what it is about, copies on the shelf, and the estimated wait.",
      inputSchema: z.object({ workId: WorkId }),
      annotations: readOnly,
    },
    ({ workId }) =>
      guarded("get_book", async () => {
        const w = await getWork(deps.db, {
          libraryId,
          workId,
          age,
          now: deps.now(),
        });
        const about = await describe(deps, workId);
        const wait = w.waitForNewHold;
        return {
          workId: w.workId,
          title: cleanText(w.title, LIMITS.title),
          authors: cleanText(w.authorLine, LIMITS.title),
          copies: w.availability.copies,
          onShelf: w.availability.available,
          holdsWaiting: w.availability.holdsWaiting,
          estimatedWait: wait
            ? {
                lowDays: wait.lowDays,
                highDays: wait.highDays,
                demoEstimate: wait.isDemo,
              }
            : null,
          ...about,
        };
      }),
  );

  server.registerTool(
    "similar_books",
    {
      description:
        "Books in this library like the one given, and what they share.",
      inputSchema: z.object({ workId: WorkId }),
      annotations: readOnly,
    },
    ({ workId }) =>
      guarded("similar_books", async () => {
        const found = await similarWorks(deps.db, {
          libraryId,
          workId,
          age,
          ...(await closeWorks(deps.discovery, libraryId, workId)),
          limit: MAX_RESULTS,
        });
        return {
          books: found.map((f) => ({
            ...book(f.edition),
            sameAuthor: f.why.sameAuthor,
            sharedSubjects: f.why.sharedSubjects.map((s) =>
              cleanText(s, LIMITS.title),
            ),
            oftenBorrowedTogether: f.why.borrowedTogether,
          })),
        };
      }),
  );

  return server;
}

async function describe(deps: ApiDeps, workId: string) {
  if (!deps.discovery) return { subjects: [], description: null };
  try {
    const [d] = await deps.discovery
      .select({ subjects: work.subjects, description: work.description })
      .from(work)
      .where(eq(work.id, workId));
    return {
      subjects: (d?.subjects ?? [])
        .slice(0, 8)
        .map((s) => cleanText(s, LIMITS.title)),
      description: cleanText(d?.description, LIMITS.description) || null,
    };
  } catch {
    // The discovery database is optional; the circulation facts still stand.
    return { subjects: [], description: null };
  }
}

/** Serves one request. Nothing is kept between requests, so it suits serverless. */
export async function serveMcp(
  deps: ApiDeps,
  libraryId: string,
  request: Request,
): Promise<Response> {
  const handler = createMcpHandler(() => catalogueServer(deps, libraryId), {
    responseMode: "json",
    onerror: (err) => console.warn("[mcp]", { name: err.name }),
  });
  return handler.fetch(request);
}
