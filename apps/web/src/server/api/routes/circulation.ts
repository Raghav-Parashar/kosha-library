// Loans, holds and fines. The acting member always comes from the session (requireActor).
import { createRoute, z } from "@hono/zod-openapi";
import {
  cancelHold,
  checkout,
  collectFine,
  getFine,
  getHold,
  getLoan,
  listFines,
  listHolds,
  listLoans,
  placeHold,
  renewLoan,
  requireStaff,
  returnLoan,
  waiveFine,
} from "@kosha/core";
import type { App } from "../context";
import {
  guardWrite,
  idempotent,
  rateLimit,
  requireActor,
  toJson,
} from "../guards";
import {
  Fine,
  FinePage,
  Hold,
  HoldPage,
  IdempotencyHeader,
  Loan,
  LoanPage,
  PageQuery,
  problemResponses,
  ReturnResult,
  Uuid,
} from "../schemas";

const security = [{ session: [] }];
const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
const body = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: { "application/json": { schema } },
});
const IdParam = z.object({ id: Uuid });
const ForMember = Uuid.optional().openapi({
  description: "Staff only. Members always act for themselves.",
});
const writeProblems = problemResponses(400, 401, 403, 404, 409, 422, 429);

export function registerCirculation(app: App) {
  // ---- Loans ----
  app.openapi(
    createRoute({
      method: "get",
      path: "/loans",
      tags: ["Loans"],
      summary: "Loans: your own, or any member's for staff",
      security,
      request: {
        query: PageQuery.extend({
          memberId: ForMember,
          status: z.enum(["active", "returned", "overdue", "all"]).optional(),
        }),
      },
      responses: {
        200: json(LoanPage, "Loans"),
        ...problemResponses(401, 403, 422),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      const page = await listLoans(c.get("deps").db, actor, {
        ...c.req.valid("query"),
        now: c.get("deps").now(),
      });
      return c.json(toJson(page) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/loans/{id}",
      tags: ["Loans"],
      summary: "One loan",
      security,
      request: { params: IdParam },
      responses: { 200: json(Loan, "Loan"), ...problemResponses(401, 404) },
    }),
    async (c) => {
      const actor = requireActor(c);
      const l = await getLoan(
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
      method: "post",
      path: "/loans",
      tags: ["Loans"],
      summary:
        "Staff: check out a copy to a member at the desk (Idempotency-Key required)",
      description:
        "Staff only; members get 403. `memberId` is the borrower (defaults to the acting staff member). Members borrow by placing holds.",
      security,
      request: {
        headers: IdempotencyHeader,
        body: body(
          z
            .object({
              copyId: Uuid.optional(),
              barcode: z.string().min(1).max(64).optional(),
              memberId: ForMember,
            })
            .refine((b) => !b.copyId !== !b.barcode, {
              message: "Give exactly one of copyId or barcode",
            }),
        ),
      },
      responses: { 201: json(Loan, "Loan created"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      // Refuse members before the Idempotency-Key check, so they get 403 rather than 400.
      requireStaff(actor);
      const input = c.req.valid("json");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: true, body: input },
        async (key) => {
          const l = await checkout(c.get("deps").db, actor, {
            ...input,
            idempotencyKey: key as string,
            now: c.get("deps").now(),
          });
          return { status: 201, body: toJson(l) };
        },
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/loans/{id}/return",
      tags: ["Loans"],
      summary:
        "Staff: return a loan at the desk; any fine is charged and the copy goes to the next hold",
      description:
        "Staff only; members get 403, so nobody can mark a book returned while still holding it.",
      security,
      request: { params: IdParam, headers: IdempotencyHeader },
      responses: { 200: json(ReturnResult, "Returned"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      requireStaff(actor);
      const { id } = c.req.valid("param");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: { id } },
        async () => {
          const r = await returnLoan(c.get("deps").db, actor, {
            loanId: id,
            now: c.get("deps").now(),
          });
          return { status: 200, body: toJson(r) };
        },
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/loans/{id}/renew",
      tags: ["Loans"],
      summary:
        "Renew a loan (under the renewal limit, not overdue, nobody waiting)",
      security,
      request: { params: IdParam, headers: IdempotencyHeader },
      responses: { 200: json(Loan, "Renewed"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      const { id } = c.req.valid("param");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: { id } },
        async () => {
          const l = await renewLoan(c.get("deps").db, actor, {
            loanId: id,
            now: c.get("deps").now(),
          });
          return { status: 200, body: toJson(l) };
        },
      );
    },
  );

  // ---- Holds ----
  app.openapi(
    createRoute({
      method: "get",
      path: "/holds",
      tags: ["Holds"],
      summary: "Holds, with queue position and an estimated wait",
      security,
      request: {
        query: PageQuery.extend({
          memberId: ForMember,
          status: z.enum(["open", "closed", "all"]).optional(),
        }),
      },
      responses: {
        200: json(HoldPage, "Holds"),
        ...problemResponses(401, 403, 422),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      const page = await listHolds(c.get("deps").db, actor, {
        ...c.req.valid("query"),
        now: c.get("deps").now(),
      });
      return c.json(toJson(page) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/holds/{id}",
      tags: ["Holds"],
      summary: "One hold",
      security,
      request: { params: IdParam },
      responses: { 200: json(Hold, "Hold"), ...problemResponses(401, 404) },
    }),
    async (c) => {
      const actor = requireActor(c);
      const h = await getHold(
        c.get("deps").db,
        actor,
        c.req.valid("param").id,
        { now: c.get("deps").now() },
      );
      return c.json(toJson(h) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/holds",
      tags: ["Holds"],
      summary: "Place a hold on an edition",
      security,
      request: {
        headers: IdempotencyHeader,
        body: body(z.object({ editionId: Uuid, memberId: ForMember })),
      },
      responses: { 201: json(Hold, "Hold placed"), ...writeProblems },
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
          const h = await placeHold(c.get("deps").db, actor, {
            ...input,
            now: c.get("deps").now(),
          });
          return { status: 201, body: toJson(h) };
        },
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/holds/{id}/cancel",
      tags: ["Holds"],
      summary: "Cancel a hold; a copy set aside goes to the next person",
      security,
      request: { params: IdParam, headers: IdempotencyHeader },
      responses: { 200: json(Hold, "Cancelled"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      const { id } = c.req.valid("param");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: { id } },
        async () => {
          const h = await cancelHold(c.get("deps").db, actor, {
            holdId: id,
            now: c.get("deps").now(),
          });
          return { status: 200, body: toJson(h) };
        },
      );
    },
  );

  // ---- Fines ----
  app.openapi(
    createRoute({
      method: "get",
      path: "/fines",
      tags: ["Fines"],
      summary: "Fines, amounts in paise",
      security,
      request: {
        query: PageQuery.extend({
          memberId: ForMember,
          status: z.enum(["open", "paid", "waived", "all"]).optional(),
        }),
      },
      responses: {
        200: json(FinePage, "Fines"),
        ...problemResponses(401, 403, 422),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      const page = await listFines(
        c.get("deps").db,
        actor,
        c.req.valid("query"),
      );
      return c.json(toJson(page) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/fines/{id}",
      tags: ["Fines"],
      summary: "One fine, with the rule snapshot that produced it",
      security,
      request: { params: IdParam },
      responses: { 200: json(Fine, "Fine"), ...problemResponses(401, 404) },
    }),
    async (c) => {
      const f = await getFine(
        c.get("deps").db,
        requireActor(c),
        c.req.valid("param").id,
      );
      return c.json(toJson(f) as never, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/fines/{id}/collect",
      tags: ["Fines"],
      summary: "Staff: record a cash payment",
      security,
      request: { params: IdParam, headers: IdempotencyHeader },
      responses: { 200: json(Fine, "Paid"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      const { id } = c.req.valid("param");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: { id } },
        async () => {
          const f = await collectFine(c.get("deps").db, actor, {
            fineId: id,
            now: c.get("deps").now(),
          });
          return { status: 200, body: toJson(f) };
        },
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/fines/{id}/waive",
      tags: ["Fines"],
      summary: "Staff: waive a fine (reason required, kept in the audit log)",
      security,
      request: {
        params: IdParam,
        headers: IdempotencyHeader,
        body: body(z.object({ reason: z.string().trim().min(3).max(500) })),
      },
      responses: { 200: json(Fine, "Waived"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      const { id } = c.req.valid("param");
      const { reason } = c.req.valid("json");
      await guardWrite(c, actor);
      return idempotent(
        c,
        actor,
        { required: false, body: { id, reason } },
        async () => {
          const f = await waiveFine(c.get("deps").db, actor, {
            fineId: id,
            reason,
            now: c.get("deps").now(),
          });
          return { status: 200, body: toJson(f) };
        },
      );
    },
  );
}
