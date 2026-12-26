// Public catalogue (an OPAC): search, works, editions and copies. No sign-in needed; signed in with a
// child's or teen's account, only the books marked for them.
import { createRoute, z } from "@hono/zod-openapi";
import {
  getEdition,
  getWork,
  listCopies,
  listEditions,
  readerBand,
  searchCatalog,
  setWorkAgeBand,
} from "@kosha/core";
import { work } from "@kosha/db";
import { eq } from "drizzle-orm";
import type { App } from "../context";
import {
  clientIp,
  guardWrite,
  rateLimit,
  requireActor,
  toJson,
} from "../guards";
import {
  AgeBandSchema,
  CopyPage,
  Edition,
  EditionPage,
  PageQuery,
  problemResponses,
  SearchResults,
  Uuid,
  Work,
} from "../schemas";

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

export function registerCatalog(app: App) {
  app.openapi(
    createRoute({
      method: "get",
      path: "/search",
      tags: ["Catalogue"],
      summary: "Search over this library's editions",
      description:
        "Typo-tolerant. Queries are logged anonymously (text, result count and day only). When the words match little and embeddings are configured, books close in meaning follow.",
      request: {
        query: PageQuery.extend({
          q: z.string().trim().min(1).max(200).openapi({ example: "malgudi" }),
        }),
      },
      responses: {
        200: json(SearchResults, "Results"),
        ...problemResponses(422, 429),
      },
    }),
    async (c) => {
      await rateLimit(c, "search", clientIp(c));
      const { q, cursor, limit } = c.req.valid("query");
      const res = await searchCatalog(c.get("deps").db, {
        libraryId: c.get("libraryId"),
        q,
        age: readerBand(c.get("actor")),
        cursor,
        limit,
        now: c.get("deps").now(),
        semantic: c.get("deps").semantic,
      });
      return c.json(toJson(res) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/works/{id}",
      tags: ["Catalogue"],
      summary:
        "A work as this library holds it, with availability and the estimated wait for a new hold",
      request: {
        params: z.object({
          id: z
            .string()
            .min(1)
            .max(120)
            .openapi({ example: "kosha:atomic-habits" }),
        }),
      },
      responses: { 200: json(Work, "Work"), ...problemResponses(404) },
    }),
    async (c) => {
      const deps = c.get("deps");
      const { id } = c.req.valid("param");
      const view = await getWork(deps.db, {
        libraryId: c.get("libraryId"),
        workId: id,
        age: readerBand(c.get("actor")),
        now: deps.now(),
      });
      let discovery = null;
      if (deps.discovery) {
        try {
          const [w] = await deps.discovery
            .select()
            .from(work)
            .where(eq(work.id, id));
          if (w)
            discovery = {
              subjects: w.subjects,
              firstYear: w.firstYear,
              description: w.description,
            };
        } catch {
          // The discovery database is optional; the circulation view still stands.
        }
      }
      return c.json(toJson({ ...view, discovery }) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/works/{id}/age-band",
      tags: ["Catalogue"],
      summary:
        "Staff: say who a book suits. Children's and teens' accounts see only marked books.",
      security: [{ session: [] }],
      request: {
        params: z.object({ id: z.string().min(1).max(120) }),
        body: {
          required: true,
          content: {
            "application/json": {
              schema: z.object({ ageBand: AgeBandSchema.nullable() }),
            },
          },
        },
      },
      responses: {
        200: json(
          z
            .object({ workId: z.string(), ageBand: AgeBandSchema.nullable() })
            .openapi("WorkAgeBand"),
          "The mark",
        ),
        ...problemResponses(400, 401, 403, 404, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const r = await setWorkAgeBand(c.get("deps").db, actor, {
        workId: c.req.valid("param").id,
        ageBand: c.req.valid("json").ageBand,
      });
      return c.json(toJson(r) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/editions",
      tags: ["Catalogue"],
      summary: "Editions held, by title",
      request: {
        query: PageQuery.extend({ workId: z.string().max(120).optional() }),
      },
      responses: {
        200: json(EditionPage, "Editions"),
        ...problemResponses(422),
      },
    }),
    async (c) => {
      const q = c.req.valid("query");
      const page = await listEditions(c.get("deps").db, {
        ...q,
        libraryId: c.get("libraryId"),
        age: readerBand(c.get("actor")),
      });
      return c.json(toJson(page) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/editions/{id}",
      tags: ["Catalogue"],
      summary: "One edition with availability",
      request: { params: z.object({ id: Uuid }) },
      responses: { 200: json(Edition, "Edition"), ...problemResponses(404) },
    }),
    async (c) => {
      const e = await getEdition(
        c.get("deps").db,
        c.get("libraryId"),
        c.req.valid("param").id,
        readerBand(c.get("actor")),
      );
      return c.json(toJson(e) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/copies",
      tags: ["Catalogue"],
      summary: "Copies, by accession number; filter by edition or barcode",
      request: {
        query: PageQuery.extend({
          editionId: Uuid.optional(),
          barcode: z.string().max(64).optional(),
        }),
      },
      responses: { 200: json(CopyPage, "Copies"), ...problemResponses(422) },
    }),
    async (c) => {
      const q = c.req.valid("query");
      const page = await listCopies(c.get("deps").db, {
        ...q,
        libraryId: c.get("libraryId"),
        age: readerBand(c.get("actor")),
      });
      return c.json(toJson(page) as never, 200);
    },
  );
}
