// Staff reports for the command centre.
import { createRoute, z } from "@hono/zod-openapi";
import { buyNext, kpis, notFoundSearches, orderCopies } from "@kosha/core";
import type { App } from "../context";
import { guardWrite, idempotent, requireActor, toJson } from "../guards";
import {
  BuyNext,
  IdempotencyHeader,
  Kpis,
  NotFoundSearches,
  PurchaseOrder,
  problemResponses,
  Uuid,
} from "../schemas";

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

  app.openapi(
    createRoute({
      method: "post",
      path: "/purchase-orders",
      tags: ["Reports"],
      summary:
        "Staff: order more copies of an edition (Order on a buy-next row files a purchase slip)",
      security,
      request: {
        headers: IdempotencyHeader,
        body: {
          required: true,
          content: {
            "application/json": {
              schema: z.object({
                editionId: Uuid,
                copies: z.number().int().min(1).max(50),
              }),
            },
          },
        },
      },
      responses: {
        201: {
          description: "Purchase slip filed",
          content: { "application/json": { schema: PurchaseOrder } },
        },
        ...problemResponses(400, 401, 403, 404, 409, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      const input = c.req.valid("json");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: input },
        async () => {
          const o = await orderCopies(c.get("deps").db, actor, {
            ...input,
            now: c.get("deps").now(),
          });
          return { status: 201, body: toJson(o) };
        },
      );
    },
  );
}
