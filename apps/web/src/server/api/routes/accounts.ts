// Real sign-in: a card number and a password, set with a one-time code from the desk (core/accounts.ts).
import { createRoute, z } from "@hono/zod-openapi";
import {
  changePassword,
  issueSetupCode,
  redeemSetupCode,
  registerMember,
  type SignedIn,
  signInWithCard,
} from "@kosha/core";
import { member } from "@kosha/db";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { passwords as scrypt } from "../../passwords";
import type { App, AppEnv } from "../context";
import {
  clientIp,
  guardWrite,
  rateLimit,
  requireActor,
  toJson,
} from "../guards";
import { ProblemError } from "../problem";
import { AgeBandSchema, problemResponses, SessionInfo, Uuid } from "../schemas";
import { forwardCookies, sessionInfo } from "./system";

const security = [{ session: [] }];
const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
const body = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: { "application/json": { schema } },
});
const Card = z.string().trim().min(1).max(40);
// Long enough for any real password, short enough that hashing one can't be made a burden.
const Password = z.string().min(1).max(200);
const SetupCode = z
  .object({ setupCode: z.string(), expiresAt: z.string() })
  .openapi("SetupCode");

/** Starts the session for someone core has just let in, and answers as GET /session does. */
async function enter(c: Context<AppEnv>, who: SignedIn) {
  const deps = c.get("deps");
  const res = await deps.auth.api.signInMember({
    body: { userId: who.userId },
    headers: c.req.raw.headers,
    asResponse: true,
  });
  if (!res.ok)
    throw new ProblemError(502, "sign_in_failed", "Could not start a session");
  forwardCookies(c, res);
  const { sessionId } = (await res.json()) as { sessionId: string };
  const [m] = await deps.db
    .select()
    .from(member)
    .where(eq(member.id, who.memberId));
  if (!m) throw new ProblemError(502, "sign_in_failed", "No such member");
  c.set("sessionId", sessionId);
  c.set("actor", {
    userId: who.userId,
    memberId: m.id,
    libraryId: m.libraryId,
    role: m.role,
    ageBand: m.ageBand,
  });
  return c.json((await sessionInfo(c)) as never, 200);
}

export function registerAccounts(app: App) {
  app.openapi(
    createRoute({
      method: "post",
      path: "/session/card",
      tags: ["Session"],
      summary:
        "Sign in with a library card number and password. Sets an HttpOnly session cookie.",
      request: {
        body: body(z.object({ cardNumber: Card, password: Password })),
      },
      responses: {
        200: json(SessionInfo, "Signed in"),
        ...problemResponses(401, 422, 429),
      },
    }),
    async (c) => {
      await rateLimit(c, "signIn", clientIp(c));
      const deps = c.get("deps");
      return enter(
        c,
        await signInWithCard(deps.db, deps.passwords ?? scrypt, {
          libraryId: c.get("libraryId"),
          ...c.req.valid("json"),
          now: deps.now(),
        }),
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/session/setup",
      tags: ["Session"],
      summary:
        "First sign-in, or a forgotten password: spend a setup code from the desk to choose a password",
      request: {
        body: body(
          z.object({
            cardNumber: Card,
            code: z.string().trim().min(1).max(40),
            password: Password,
          }),
        ),
      },
      responses: {
        200: json(SessionInfo, "Password set, and signed in"),
        ...problemResponses(401, 422, 429),
      },
    }),
    async (c) => {
      await rateLimit(c, "signIn", clientIp(c));
      const deps = c.get("deps");
      return enter(
        c,
        await redeemSetupCode(deps.db, deps.passwords ?? scrypt, {
          libraryId: c.get("libraryId"),
          ...c.req.valid("json"),
          now: deps.now(),
        }),
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/me/password",
      tags: ["Session"],
      summary:
        "Change your own password. Your other sessions are signed out; this one stays.",
      security,
      request: {
        body: body(z.object({ current: Password, next: Password })),
      },
      responses: {
        200: json(z.object({ changed: z.literal(true) }), "Changed"),
        ...problemResponses(401, 409, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const deps = c.get("deps");
      await changePassword(deps.db, deps.passwords ?? scrypt, actor, {
        ...c.req.valid("json"),
        keepSessionId: c.get("sessionId"),
        now: deps.now(),
      });
      return c.json({ changed: true as const }, 200);
    },
  );

  // Neither of the next two is replayed from an Idempotency-Key: that would mean keeping the setup
  // code itself, and only its hash is ever stored.
  app.openapi(
    createRoute({
      method: "post",
      path: "/desk/members",
      tags: ["Desk"],
      summary:
        "Staff: register a member. Answers with a one-time setup code to hand over; it is not shown again.",
      security,
      request: {
        body: body(
          z.object({
            displayName: z.string().trim().min(1).max(80),
            memberType: z.enum(["student", "faculty", "staff"]),
            ageBand: AgeBandSchema.optional(),
            role: z.enum(["member", "librarian", "admin"]).optional(),
            cardNumber: z.string().trim().min(3).max(24).optional(),
          }),
        ),
      },
      responses: {
        201: json(
          z
            .object({
              member: z.object({
                id: Uuid,
                displayName: z.string(),
                cardNumber: z.string(),
                memberType: z.enum(["student", "faculty", "staff"]),
                role: z.enum(["member", "librarian", "admin"]),
                ageBand: AgeBandSchema,
              }),
              setupCode: z.string(),
              expiresAt: z.string(),
            })
            .openapi("RegisteredMember"),
          "Registered",
        ),
        ...problemResponses(401, 403, 409, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const r = await registerMember(c.get("deps").db, actor, {
        ...c.req.valid("json"),
        now: c.get("deps").now(),
      });
      return c.json(toJson(r) as never, 201);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/desk/members/{id}/setup-code",
      tags: ["Desk"],
      summary:
        "Staff: a new setup code for a member who can't sign in. Their password and sessions end at once.",
      security,
      request: { params: z.object({ id: Uuid }) },
      responses: {
        200: json(SetupCode, "The code, shown once"),
        ...problemResponses(401, 403, 404, 409, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const r = await issueSetupCode(
        c.get("deps").db,
        actor,
        c.req.valid("param").id,
        c.get("deps").now(),
      );
      return c.json(toJson(r) as never, 200);
    },
  );
}
