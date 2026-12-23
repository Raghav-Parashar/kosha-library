// The privacy centre (any signed-in member, own record only): history on/off, export, delete.
import { createRoute, z } from "@hono/zod-openapi";
import {
  deleteMyHistory,
  exportMyData,
  privacyStatus,
  setHistoryOptIn,
} from "@kosha/core";
import type { App } from "../context";
import {
  guardWrite,
  idempotent,
  rateLimit,
  requireActor,
  toJson,
} from "../guards";
import { IdempotencyHeader, problemResponses } from "../schemas";

const security = [{ session: [] }];

const PrivacyStatus = z
  .object({
    historyOptIn: z.boolean(),
    loggedReads: z.number().int(),
    linkedReturns: z.number().int(),
  })
  .openapi("PrivacyStatus");

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

export function registerPrivacy(app: App) {
  app.openapi(
    createRoute({
      method: "get",
      path: "/me/privacy",
      tags: ["Privacy"],
      summary: "Your reading-history choice and what is kept about you",
      security,
      responses: {
        200: json(PrivacyStatus, "Status"),
        ...problemResponses(401),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      return c.json(
        toJson(await privacyStatus(c.get("deps").db, actor)) as never,
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/me/privacy/history",
      tags: ["Privacy"],
      summary: "Turn your reading history on or off (off hides it at once)",
      security,
      request: {
        body: {
          required: true,
          content: {
            "application/json": { schema: z.object({ on: z.boolean() }) },
          },
        },
      },
      responses: {
        200: json(PrivacyStatus, "Status"),
        ...problemResponses(400, 401, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const { on } = c.req.valid("json");
      return c.json(
        toJson(await setHistoryOptIn(c.get("deps").db, actor, on)) as never,
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/me/export",
      tags: ["Privacy"],
      summary: "Download everything Kosha keeps about you, as JSON",
      security,
      responses: {
        200: json(z.record(z.string(), z.unknown()), "Your data"),
        ...problemResponses(401, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      const data = await exportMyData(
        c.get("deps").db,
        actor,
        c.get("deps").now(),
      );
      c.header(
        "content-disposition",
        'attachment; filename="kosha-my-data.json"',
      );
      c.header("cache-control", "no-store");
      return c.json(data as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/me/history/delete",
      tags: ["Privacy"],
      summary:
        "Delete your reading history: the log, and the link to your returned loans",
      security,
      request: { headers: IdempotencyHeader },
      responses: {
        200: json(
          z.object({
            deletedReads: z.number().int(),
            unlinkedReturns: z.number().int(),
          }),
          "Deleted",
        ),
        ...problemResponses(401, 409, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      return idempotent(c, actor, { required: false, body: {} }, async () => ({
        status: 200,
        body: await deleteMyHistory(c.get("deps").db, actor),
      }));
    },
  );
}
