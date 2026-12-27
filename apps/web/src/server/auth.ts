// Better Auth: server-side sessions in HttpOnly cookies (no tokens in localStorage), plus a
// server-only sign-ins for demo personas (no password) and for members whose card number and
// password core has already checked. Server-only.
import { account, session, user, verification } from "@kosha/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";

/** Signs in as an existing user without a password. Callable only from server code (`auth.api`). */
function demoPersonas() {
  return {
    id: "kosha-demo-personas",
    endpoints: {
      signInDemoPersona: createAuthEndpoint.serverOnly(
        { method: "POST", body: z.object({ userId: z.string().min(1) }) },
        async (ctx) => {
          const found = await ctx.context.internalAdapter.findUserById(
            ctx.body.userId,
          );
          if (!found)
            throw new APIError("NOT_FOUND", { message: "Unknown persona" });
          // dontRememberMe: the cookie lasts for the browser session and the session for a day.
          const created = await ctx.context.internalAdapter.createSession(
            found.id,
            true,
          );
          if (!created)
            throw new APIError("INTERNAL_SERVER_ERROR", {
              message: "No session",
            });
          await setSessionCookie(ctx, { session: created, user: found }, true);
          return ctx.json({ sessionId: created.id, userId: found.id });
        },
      ),
      /** After core has checked a card number and password (core/accounts.ts). */
      signInMember: createAuthEndpoint.serverOnly(
        { method: "POST", body: z.object({ userId: z.string().min(1) }) },
        async (ctx) => {
          const found = await ctx.context.internalAdapter.findUserById(
            ctx.body.userId,
          );
          if (!found)
            throw new APIError("NOT_FOUND", { message: "Unknown member" });
          const created = await ctx.context.internalAdapter.createSession(
            found.id,
          );
          if (!created)
            throw new APIError("INTERNAL_SERVER_ERROR", {
              message: "No session",
            });
          await setSessionCookie(ctx, { session: created, user: found });
          return ctx.json({ sessionId: created.id, userId: found.id });
        },
      ),
    },
  } as const;
}

export interface AuthOptions {
  // Any Drizzle Postgres database with the auth tables.
  db: Parameters<typeof drizzleAdapter>[0];
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
  secureCookies: boolean;
}

export function createAuth(o: AuthOptions) {
  return betterAuth({
    appName: "Kosha Library",
    baseURL: o.baseURL,
    basePath: "/api/v1/auth",
    secret: o.secret,
    trustedOrigins: o.trustedOrigins,
    database: drizzleAdapter(o.db, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    // Better Auth's own email sign-in stays off: members sign in by card number (core/accounts.ts),
    // and demo personas by name.
    emailAndPassword: { enabled: false },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      cookiePrefix: "kosha",
      useSecureCookies: o.secureCookies,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
    },
    rateLimit: { enabled: false }, // our own limiter covers sign-in (see api/rate-limit.ts)
    telemetry: { enabled: false },
    plugins: [demoPersonas()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
