// Staff reports for the command centre.
import { createRoute, z } from "@hono/zod-openapi";
import { buyNext, kpis, notFoundSearches } from "@kosha/core";
import type { App } from "../context";
import { requireActor, toJson } from "../guards";
import { BuyNext, Kpis, NotFoundSearches, problemResponses } from "../schemas";

const security = [{ session: [] }];

export function registerReports(app: App) {
  app.openapi(
    createRoute({
      method: "get",
      path: "/reports/kpis",
      tags: ["Reports"],
      summary:
        "Staff: today's circulation figures (labelled demo in the demo library)",
      security,
      responses: {
        200: {
          description: "KPIs",
          content: { "application/json": { schema: Kpis } },
        },
        ...problemResponses(401, 403),
      },
    }),
    async (c) =>
      c.json(
        toJson(
          await kpis(c.get("deps").db, requireActor(c), c.get("deps").now()),
        ) as never,
        200,
      ),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/reports/buy-next",
      tags: ["Reports"],
      summary: "Staff: editions ranked by holds per copy",
      security,
      request: {
        query: z.object({
          limit: z.coerce.number().int().min(1).max(100).optional(),
        }),
      },
      responses: {
        200: {
          description: "Buy next",
          content: { "application/json": { schema: BuyNext } },
        },
        ...problemResponses(401, 403),
      },
    }),
    async (c) => {
      const items = await buyNext(
        c.get("deps").db,
        requireActor(c),
        c.req.valid("query"),
      );
      return c.json({ items } as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/reports/not-found-searches",
      tags: ["Reports"],
      summary: "Staff: searches that found nothing, most frequent first",
      security,
      request: {
        query: z.object({
          days: z.coerce.number().int().min(1).max(365).optional(),
          limit: z.coerce.number().int().min(1).max(100).optional(),
        }),
      },
      responses: {
        200: {
          description: "Not-found searches",
          content: { "application/json": { schema: NotFoundSearches } },
        },
        ...problemResponses(401, 403),
      },
    }),
    async (c) => {
      const items = await notFoundSearches(c.get("deps").db, requireActor(c), {
        ...c.req.valid("query"),
        now: c.get("deps").now(),
      });
      return c.json({ items } as never, 200);
    },
  );
}
