// The AI librarian (spec §4). Chat streams over SSE; only the member's own confirm runs a proposal.
import { createRoute, z } from "@hono/zod-openapi";
import { runLibrarian, type Source } from "@kosha/ai";
import { cancelProposal, confirmProposal } from "@kosha/core";
import { streamSSE } from "hono/streaming";
import { auditedTools } from "../../audited-tools";
import { librarianToolsFor } from "../../librarian-tools";
import type { App } from "../context";
import {
  guardWrite,
  idempotent,
  rateLimit,
  requireActor,
  spendAiTurn,
  toJson,
} from "../guards";
import {
  AiAction,
  ChatBody,
  ConfirmResult,
  IdempotencyHeader,
  problemResponses,
  Uuid,
} from "../schemas";

const security = [{ session: [] }];
const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
const IdParam = z.object({ id: Uuid });
const writeProblems = problemResponses(400, 401, 404, 409, 422, 429);

export function registerAi(app: App) {
  app.openapi(
    createRoute({
      method: "post",
      path: "/ai/chat",
      tags: ["AI"],
      summary:
        "Ask the librarian. Streams intent, cards, text, proposal, replace, error and done events.",
      description:
        "Server-sent events. Every answer is AI-marked; a template answers when no model is available or the daily budget is spent. Proposals are pending until confirmed.",
      security,
      request: {
        body: {
          required: true,
          content: { "application/json": { schema: ChatBody } },
        },
      },
      responses: {
        200: {
          description: "An event stream",
          content: { "text/event-stream": { schema: z.string() } },
        },
        ...problemResponses(401, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "ai", actor.userId);
      const { message, history, mode } = c.req.valid("json");
      const deps = c.get("deps");
      // The template answer itself has no budget: only live model turns spend one.
      const live = mode !== "template" && deps.librarian.providers.length > 0;
      const overBudget = live && (await spendAiTurn(c, actor));
      const { tools, record } = auditedTools(
        librarianToolsFor(
          deps.db,
          actor,
          deps.now(),
          deps.discovery,
          deps.semantic,
        ),
        deps.db,
        actor,
      );
      return streamSSE(c, async (stream) => {
        const abort = new AbortController();
        stream.onAbort(() => abort.abort());
        let source: Source | "stopped" = "stopped";
        try {
          for await (const ev of runLibrarian({
            providers: deps.librarian.providers,
            breaker: deps.librarian.breaker,
            timeouts: deps.librarian.timeouts,
            tools,
            message,
            history,
            forceTemplate: mode === "template" || overBudget,
            signal: abort.signal,
          })) {
            if (ev.type === "done") source = ev.source;
            await stream.writeSSE({ event: ev.type, data: JSON.stringify(ev) });
          }
        } catch (err) {
          if (abort.signal.aborted) return; // the client is gone
          console.error("[ai]", err);
          await stream.writeSSE({
            event: "error",
            data: JSON.stringify({
              type: "error",
              message:
                "The librarian couldn’t answer just now. Try again in a moment.",
            }),
          });
          await stream.writeSSE({
            event: "done",
            data: JSON.stringify({ type: "done", source: "template" }),
          });
        } finally {
          await record(source);
        }
      }) as never;
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/ai/actions/{id}/confirm",
      tags: ["AI"],
      summary:
        "Confirm a proposal (your own, pending, not expired): places the hold or renews the loan",
      security,
      request: { params: IdParam, headers: IdempotencyHeader },
      responses: { 200: json(ConfirmResult, "Done"), ...writeProblems },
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
          const r = await confirmProposal(
            c.get("deps").db,
            actor,
            id,
            c.get("deps").now(),
          );
          return { status: 200, body: toJson(r) };
        },
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/ai/actions/{id}/cancel",
      tags: ["AI"],
      summary: "Decline a proposal (Not now)",
      security,
      request: { params: IdParam },
      responses: { 200: json(AiAction, "Cancelled"), ...writeProblems },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "write", actor.userId);
      const r = await cancelProposal(
        c.get("deps").db,
        actor,
        c.req.valid("param").id,
        c.get("deps").now(),
      );
      return c.json(toJson(r) as never, 200);
    },
  );
}
