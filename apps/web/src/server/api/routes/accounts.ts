// Real sign-in: a card number and a password, set with a one-time code from the desk (core/accounts.ts).
import { createRoute, z } from "@hono/zod-openapi";
import {
  changePassword,
  closeAccount,
  confirmEmail,
  confirmPassword,
  contactOf,
  issueSetupCode,
  normalCard,
  redeemSetupCode,
  registerMember,
  removeEmail,
  requestEmail,
  requestPasswordReset,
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

const Contact = z
  .object({ email: z.string().nullable(), pending: z.string().nullable() })
  .openapi("Contact");

/** Links in a message lead back to the address the request came to, if it is one of ours. */
function ownOrigin(c: Context<AppEnv>): string {
  const origins = c.get("deps").trustedOrigins;
  const host = c.req.header("host");
  return (
    origins.find((o) => new URL(o).host === host) ?? (origins[0] as string)
  );
}

function mailer(c: Context<AppEnv>) {
  const send = c.get("deps").sendNotice;
  if (!send)
    throw new ProblemError(
      409,
      "email_off",
      "This library doesn’t send email",
      "Ask at the desk instead.",
    );
  return send;
}

/** The same wait whether or not the card is known, so the clock gives nothing away. */
const atLeast = async <T>(ms: number, work: Promise<T>): Promise<T> =>
  (await Promise.all([work, new Promise((r) => setTimeout(r, ms))]))[0];

export function registerAccounts(app: App) {
  app.openapi(
    createRoute({
      method: "post",
      path: "/session/reset",
      tags: ["Session"],
      summary:
        "Forgotten password: sends a link to the card's confirmed email address, if it has one. The answer is the same either way.",
      request: { body: body(z.object({ cardNumber: Card })) },
      responses: {
        202: json(z.object({ asked: z.literal(true) }), "Asked"),
        ...problemResponses(409, 422, 429),
      },
    }),
    async (c) => {
      const send = mailer(c);
      const { cardNumber } = c.req.valid("json");
      await rateLimit(c, "signIn", clientIp(c));
      await rateLimit(
        c,
        "mail",
        `${c.get("libraryId")}:${normalCard(cardNumber)}`,
      );
      const deps = c.get("deps");
      // The message itself goes after the answer has left, where there is a way to do that: how
      // long a mail service takes must not say whether this card has an address.
      const later = deps.defer;
      await atLeast(
        deps.resetFloorMs ?? 400,
        requestPasswordReset(deps.db, {
          libraryId: c.get("libraryId"),
          cardNumber,
          origin: ownOrigin(c),
          send: later ? async (m) => later(send(m).catch(() => {})) : send,
          now: deps.now(),
        }),
      );
      return c.json({ asked: true as const }, 202);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/session/email/confirm",
      tags: ["Session"],
      summary: "Confirm an email address with the token from its link",
      request: {
        body: body(z.object({ token: z.string().min(20).max(100) })),
      },
      responses: {
        200: json(z.object({ confirmed: z.literal(true) }), "Confirmed"),
        ...problemResponses(422, 429),
      },
    }),
    async (c) => {
      await rateLimit(c, "signIn", clientIp(c));
      await confirmEmail(c.get("deps").db, {
        libraryId: c.get("libraryId"),
        token: c.req.valid("json").token,
        now: c.get("deps").now(),
      });
      return c.json({ confirmed: true as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/me/email",
      tags: ["Session"],
      summary: "Your confirmed email address, and one waiting to be confirmed",
      security,
      responses: { 200: json(Contact, "Contact"), ...problemResponses(401) },
    }),
    async (c) => {
      const actor = requireActor(c);
      await rateLimit(c, "read", actor.userId);
      return c.json(
        await contactOf(c.get("deps").db, actor, c.get("deps").now()),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/me/email",
      tags: ["Session"],
      summary:
        "Give an email address, with your password. A link goes to it; it counts once the link is opened.",
      security,
      request: {
        body: body(
          z.object({ email: z.string().max(254), password: Password }),
        ),
      },
      responses: {
        202: json(Contact, "A link is on its way"),
        ...problemResponses(401, 409, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      const send = mailer(c);
      await guardWrite(c, actor);
      await rateLimit(c, "mail", actor.memberId);
      const deps = c.get("deps");
      const { email, password } = c.req.valid("json");
      // A confirmed address can receive a password link: a session alone must not change it.
      const proven = await confirmPassword(
        deps.db,
        deps.passwords ?? scrypt,
        actor,
        password,
        deps.now(),
      );
      const r = await requestEmail(deps.db, actor, {
        email,
        proven,
        origin: ownOrigin(c),
        send,
        now: deps.now(),
      });
      return c.json(r, 202);
    },
  );

  app.openapi(
    createRoute({
      method: "delete",
      path: "/me/email",
      tags: ["Session"],
      summary:
        "Remove your email address, with your password: no more notices or password links",
      security,
      request: { body: body(z.object({ password: Password })) },
      responses: {
        200: json(Contact, "Removed"),
        ...problemResponses(401, 409, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const deps = c.get("deps");
      const proven = await confirmPassword(
        deps.db,
        deps.passwords ?? scrypt,
        actor,
        c.req.valid("json").password,
        deps.now(),
      );
      return c.json(
        await removeEmail(deps.db, actor, deps.sendNotice, proven),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/me/close",
      tags: ["Session"],
      summary:
        "Close your own account, for good. Needs your password, no books out and no open fines.",
      security,
      request: { body: body(z.object({ password: Password })) },
      responses: {
        200: json(z.object({ closed: z.literal(true) }), "Closed"),
        ...problemResponses(401, 409, 422, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const deps = c.get("deps");
      const proven = await confirmPassword(
        deps.db,
        deps.passwords ?? scrypt,
        actor,
        c.req.valid("json").password,
        deps.now(),
      );
      const r = await closeAccount(deps.db, actor, {
        proven,
        now: deps.now(),
      });
      // The session went with the account; take its cookie away too.
      try {
        const res = await deps.auth.api.signOut({
          headers: c.req.raw.headers,
          asResponse: true,
        });
        forwardCookies(c, res);
      } catch {
        // Nothing left to sign out of: the cookie now names no session.
      }
      return c.json(r, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/desk/members/{id}/close",
      tags: ["Desk"],
      summary:
        "Staff: close a member's account, for good. Refused while books are out or fines are open.",
      security,
      request: { params: z.object({ id: Uuid }) },
      responses: {
        200: json(z.object({ closed: z.literal(true) }), "Closed"),
        ...problemResponses(401, 403, 404, 409, 429),
      },
    }),
    async (c) => {
      const actor = requireActor(c);
      await guardWrite(c, actor);
      const r = await closeAccount(c.get("deps").db, actor, {
        memberId: c.req.valid("param").id,
        now: c.get("deps").now(),
      });
      return c.json(r, 200);
    },
  );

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
