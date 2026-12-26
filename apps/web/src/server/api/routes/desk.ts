// The circulation desk's scans (staff only): a member card, a copy barcode.
import { createRoute, z } from "@hono/zod-openapi";
import {
  deskCopy,
  deskMember,
  memberLedger,
  setClosedDay,
  setMemberAgeBand,
} from "@kosha/core";
import type { App } from "../context";
import { guardWrite, rateLimit, requireActor, toJson } from "../guards";
import { AgeBandSchema, problemResponses, Uuid } from "../schemas";

const security = [{ session: [] }];

const DeskMember = z
  .object({
    id: Uuid,
    displayName: z.string(),
    cardNumber: z.string(),
    memberType: z.string(),
    activeLoans: z.number().int(),
    overdueLoans: z.number().int(),
    openHolds: z.number().int(),
    openFinesPaise: z.number().int(),
  })
  .openapi("DeskMember");

const DeskCopy = z
  .object({
    copyId: Uuid,
    accessionNo: z.string(),
    barcode: z.string(),
    shelf: z.string(),
    status: z.string(),
    editionId: Uuid,
    workId: z.string(),
    title: z.string(),
    authorLine: z.string(),
    loan: z
      .object({ id: Uuid, dueDate: z.string(), isOverdue: z.boolean() })
      .nullable(),
  })
  .openapi("DeskCopy");

export function registerDesk(app: App) {
  app.openapi(
    createRoute({
      method: "get",
      path: "/desk/member",
      tags: ["Desk"],
      summary: "Staff: the member whose card was scanned",
      security,
      request: { query: z.object({ card: z.string().min(1).max(64) }) },
      responses: {
        200: {
          description: "Member",
          content: { "application/json": { schema: DeskMember } },
        },
        ...problemResponses(400, 401, 403, 404),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      const r = await deskMember(
        c.get("deps").db,
        actor,
        c.req.valid("query").card,
        c.get("deps").now(),
      );
      return c.json(toJson(r) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/desk/copy",
      tags: ["Desk"],
      summary: "Staff: the copy whose barcode or accession number was scanned",
      security,
      request: { query: z.object({ barcode: z.string().min(1).max(64) }) },
      responses: {
        200: {
          description: "Copy",
          content: { "application/json": { schema: DeskCopy } },
        },
        ...problemResponses(400, 401, 403, 404),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      const r = await deskCopy(
        c.get("deps").db,
        actor,
        c.req.valid("query").barcode,
        c.get("deps").now(),
      );
      return c.json(toJson(r) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/desk/members/{id}/ledger",
      tags: ["Desk"],
      summary:
        "Staff: a member's ledger — loans, holds, fines; never their reading history",
      security,
      request: { params: z.object({ id: Uuid }) },
      responses: {
        200: {
          description: "Ledger",
          content: {
            "application/json": {
              schema: z.record(z.string(), z.unknown()).openapi("Ledger"),
            },
          },
        },
        ...problemResponses(401, 403, 404),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      const l = await memberLedger(
        c.get("deps").db,
        actor,
        c.req.valid("param").id,
        c.get("deps").now(),
      );
      return c.json(toJson(l) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/desk/members/{id}/age-band",
      tags: ["Desk"],
      summary:
        "Staff: whose shelves a member's account sees — a child's, a teen's or an adult's",
      security,
      request: {
        params: z.object({ id: Uuid }),
        body: {
          required: true,
          content: {
            "application/json": {
              schema: z.object({ ageBand: AgeBandSchema }),
            },
          },
        },
      },
      responses: {
        200: {
          description: "The band",
          content: {
            "application/json": {
              schema: z
                .object({ memberId: Uuid, ageBand: AgeBandSchema })
                .openapi("MemberAgeBand"),
            },
          },
        },
        ...problemResponses(400, 401, 403, 404, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const r = await setMemberAgeBand(c.get("deps").db, actor, {
        memberId: c.req.valid("param").id,
        ageBand: c.req.valid("json").ageBand,
      });
      return c.json(toJson(r) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/calendar/{day}",
      tags: ["Desk"],
      summary:
        "Staff: close a day (or open it again). New due dates skip closed days; loans out keep theirs.",
      security,
      request: {
        params: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
        body: {
          required: true,
          content: {
            "application/json": {
              schema: z.object({
                closed: z.boolean(),
                reason: z.string().max(80).optional(),
              }),
            },
          },
        },
      },
      responses: {
        200: {
          description: "The day",
          content: {
            "application/json": {
              schema: z
                .object({
                  day: z.string(),
                  closed: z.boolean(),
                  reason: z.string().nullable(),
                  dueThatDay: z.number().int(),
                })
                .openapi("CalendarDay"),
            },
          },
        },
        ...problemResponses(400, 401, 403, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const { day } = c.req.valid("param");
      const { closed, reason } = c.req.valid("json");
      const r = await setClosedDay(c.get("deps").db, actor, {
        day,
        closed,
        ...(reason !== undefined ? { reason } : {}),
        now: c.get("deps").now(),
      });
      return c.json(r as never, 200);
    },
  );
}
