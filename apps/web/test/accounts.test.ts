import { createFirstAdmin, createLibrary } from "@kosha/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryRateLimiter } from "@/server/api/rate-limit";
import { passwords as scrypt } from "@/server/passwords";
import { apiHarness } from "./harness";

const NORTH = { host: "north.example.test" };
const GOOD = "four quiet reading rooms";
type H = Awaited<ReturnType<typeof apiHarness>>;
let h: H;
let admin: { cardNumber: string; cookie: string };
const sent: { to: string; subject: string; text: string }[] = [];

const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
const post = (path: string, body?: unknown, cookie?: string, at = NORTH) =>
  h.call("POST", path, {
    headers: at,
    ...(body ? { body } : {}),
    ...(cookie ? { cookie } : {}),
  });

beforeAll(async () => {
  h = await apiHarness({
    libraryHosts: { "north.example.test": "north" },
    trustedOrigins: ["http://localhost:3000", "http://north.example.test"],
    sendNotice: async (m) => {
      sent.push(m);
    },
  });
  const north = await createLibrary(h.db, { slug: "north", name: "North" });
  const first = await createFirstAdmin(h.db, {
    libraryId: north.id,
    displayName: "Asha Admin",
  });
  const r = await post("/session/setup", {
    cardNumber: first.member.cardNumber,
    code: first.setupCode,
    password: GOOD,
  });
  expect(r.status).toBe(200);
  admin = { cardNumber: first.member.cardNumber, cookie: cookieOf(r.res) };
});
afterAll(() => h.close());

describe("a new library's first day", () => {
  it("lets the first admin in, to the desk, with a cookie scripts can't read", async () => {
    const r = await post("/session/card", {
      cardNumber: admin.cardNumber.toLowerCase(),
      password: GOOD,
    });
    expect(r.status).toBe(200);
    expect(r.json.member).toMatchObject({ role: "admin", persona: null });
    expect(JSON.stringify(r.json)).not.toMatch(/setup|hash|password/i);
    for (const c of r.res.headers.getSetCookie())
      expect(c).toMatch(/HttpOnly/i);
    const desk = await h.call("GET", "/reports/kpis", {
      cookie: cookieOf(r.res),
      headers: NORTH,
    });
    expect(desk.status).toBe(200);
  });

  it("registers a member, who sets a password and sees their own shelf only", async () => {
    const made = await post(
      "/desk/members",
      { displayName: "Meera Member", memberType: "student" },
      admin.cookie,
    );
    expect(made.status).toBe(201);
    expect(made.res.headers.get("cache-control")).toBe("no-store");
    const { member, setupCode } = made.json;

    const ledger = async () =>
      (
        await h.call("GET", `/desk/members/${member.id}/ledger`, {
          cookie: admin.cookie,
          headers: NORTH,
        })
      ).json;
    expect((await ledger()).signIn.state).toBe("code");
    expect(JSON.stringify(await ledger())).not.toContain(setupCode);

    const weak = await post("/session/setup", {
      cardNumber: member.cardNumber,
      code: setupCode,
      password: "short",
    });
    expect(weak.status).toBe(422);
    expect(weak.json.detail).toMatch(/at least 10/);

    const set = await post("/session/setup", {
      cardNumber: member.cardNumber,
      code: setupCode,
      password: GOOD,
    });
    expect(set.status).toBe(200);
    expect(set.json.member).toMatchObject({
      displayName: "Meera Member",
      role: "member",
    });
    expect((await ledger()).signIn.state).toBe("password");
    const mine = cookieOf(set.res);
    const loans = await h.call("GET", "/loans", {
      cookie: mine,
      headers: NORTH,
    });
    expect(loans.status).toBe(200);
    expect(loans.json.items).toEqual([]);
    // A member is not staff, here or anywhere.
    expect(
      (
        await post(
          "/desk/members",
          { displayName: "X", memberType: "student" },
          mine,
        )
      ).status,
    ).toBe(403);
    // And their session means nothing at the other library's address.
    expect((await h.call("GET", "/loans", { cookie: mine })).status).toBe(401);
  });

  it("says the same thing for a wrong password and an unknown card", async () => {
    const wrong = await post("/session/card", {
      cardNumber: admin.cardNumber,
      password: "not the password",
    });
    const unknown = await post("/session/card", {
      cardNumber: "S27-00000",
      password: "not the password",
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(unknown.json.detail).toBe(wrong.json.detail);
    expect(wrong.res.headers.getSetCookie()).toEqual([]);
    // The right card and password, at the wrong library.
    const elsewhere = await post(
      "/session/card",
      { cardNumber: admin.cardNumber, password: GOOD },
      undefined,
      { host: "localhost:3000" },
    );
    expect(elsewhere.status).toBe(401);
  });

  it("changes a password, and a new setup code ends the old one", async () => {
    const made = await post(
      "/desk/members",
      { displayName: "Kabir", memberType: "faculty" },
      admin.cookie,
    );
    const { member, setupCode } = made.json;
    const set = await post("/session/setup", {
      cardNumber: member.cardNumber,
      code: setupCode,
      password: GOOD,
    });
    const mine = cookieOf(set.res);
    const bad = await post(
      "/me/password",
      { current: "nope nope nope", next: "another long password" },
      mine,
    );
    expect(bad.status).toBe(422);
    const ok = await post(
      "/me/password",
      { current: GOOD, next: "another long password" },
      mine,
    );
    expect(ok.json).toEqual({ changed: true });
    // This session stays.
    expect(
      (await h.call("GET", "/loans", { cookie: mine, headers: NORTH })).status,
    ).toBe(200);

    const again = await post(
      `/desk/members/${member.id}/setup-code`,
      undefined,
      admin.cookie,
    );
    expect(again.status).toBe(200);
    expect(again.json.setupCode).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect(
      (await h.call("GET", "/loans", { cookie: mine, headers: NORTH })).status,
    ).toBe(401);
    expect(
      (
        await post("/session/card", {
          cardNumber: member.cardNumber,
          password: "another long password",
        })
      ).status,
    ).toBe(401);
  });

  it("locks a card after five wrong tries", async () => {
    const made = await post(
      "/desk/members",
      { displayName: "Zoya", memberType: "student" },
      admin.cookie,
    );
    const card = made.json.member.cardNumber;
    await post("/session/setup", {
      cardNumber: card,
      code: made.json.setupCode,
      password: GOOD,
    });
    for (let i = 0; i < 5; i++)
      expect(
        (
          await post("/session/card", {
            cardNumber: card,
            password: "wrong wrong",
          })
        ).status,
      ).toBe(401);
    const locked = await post("/session/card", {
      cardNumber: card,
      password: GOOD,
    });
    expect(locked.status).toBe(429);
    expect(locked.json.detail).toMatch(/15 minutes/);
  });
});

describe("email, a forgotten password and closing", () => {
  async function member(name: string) {
    const made = await post(
      "/desk/members",
      { displayName: name, memberType: "student" },
      admin.cookie,
    );
    const set = await post("/session/setup", {
      cardNumber: made.json.member.cardNumber,
      code: made.json.setupCode,
      password: GOOD,
    });
    return {
      id: made.json.member.id as string,
      card: made.json.member.cardNumber as string,
      cookie: cookieOf(set.res),
    };
  }
  const ledgerOf = async (id: string) =>
    (
      await h.call("GET", `/desk/members/${id}/ledger`, {
        cookie: admin.cookie,
        headers: NORTH,
      })
    ).json;

  it("confirms an address by its link, which leads back to this library", async () => {
    const m = await member("Email One");
    // A session alone can't point password links somewhere new.
    for (const body of [
      { email: "thief@example.test" },
      { email: "thief@example.test", password: "not the password" },
    ])
      expect(
        (
          await h.call("PUT", "/me/email", {
            cookie: m.cookie,
            headers: NORTH,
            body,
          })
        ).status,
      ).toBe(422);
    expect(sent.some((x) => x.to === "thief@example.test")).toBe(false);
    const put = await h.call("PUT", "/me/email", {
      cookie: m.cookie,
      headers: NORTH,
      body: { email: "one@example.test", password: GOOD },
    });
    expect(put.status).toBe(202);
    expect(put.json).toEqual({ email: null, pending: "one@example.test" });
    const mail = sent.at(-1);
    expect(mail?.to).toBe("one@example.test");
    const [, token] =
      /http:\/\/north\.example\.test\/verify-email#(\S+)/.exec(
        mail?.text ?? "",
      ) ?? [];
    expect(token).toBeTruthy();
    expect((await ledgerOf(m.id)).hasEmail).toBe(false);
    // At the other library's address the token means nothing.
    expect(
      (
        await post("/session/email/confirm", { token }, undefined, {
          host: "localhost:3000",
        })
      ).status,
    ).toBe(422);
    expect((await post("/session/email/confirm", { token })).json).toEqual({
      confirmed: true,
    });
    const ledger = await ledgerOf(m.id);
    expect(ledger.hasEmail).toBe(true);
    // Staff learn that there is an address, never what it is.
    expect(JSON.stringify(ledger)).not.toContain("one@example.test");
    const mine = await h.call("GET", "/me/email", {
      cookie: m.cookie,
      headers: NORTH,
    });
    expect(mine.json).toEqual({ email: "one@example.test", pending: null });
    // Removing it takes the password too.
    expect(
      (
        await h.call("DELETE", "/me/email", {
          cookie: m.cookie,
          headers: NORTH,
          body: { password: "not the password" },
        })
      ).status,
    ).toBe(422);
    const gone = await h.call("DELETE", "/me/email", {
      cookie: m.cookie,
      headers: NORTH,
      body: { password: GOOD },
    });
    expect(gone.json).toEqual({ email: null, pending: null });
  });

  it("answers a forgotten password the same for any card, and mails only a confirmed address", async () => {
    const m = await member("Email Two");
    await h.call("PUT", "/me/email", {
      cookie: m.cookie,
      headers: NORTH,
      body: { email: "two@example.test", password: GOOD },
    });
    const token = /#(\S+)/.exec(sent.at(-1)?.text ?? "")?.[1];
    await post("/session/email/confirm", { token });
    const before = sent.length;
    const known = await post("/session/reset", { cardNumber: m.card });
    const unknown = await post("/session/reset", { cardNumber: "S27-00000" });
    expect([known.status, unknown.status]).toEqual([202, 202]);
    expect(unknown.json).toEqual(known.json);
    expect(sent.length).toBe(before + 1);
    const link = /http:\/\/north\.example\.test\/sign-in\?setup#(\S+)/.exec(
      sent.at(-1)?.text ?? "",
    )?.[1];
    const q = new URLSearchParams(link);
    // The old password still works until the link is used.
    expect(
      (await post("/session/card", { cardNumber: m.card, password: GOOD }))
        .status,
    ).toBe(200);
    const set = await post("/session/setup", {
      cardNumber: q.get("card"),
      code: q.get("code"),
      password: "a wholly new password",
    });
    expect(set.status).toBe(200);
    expect(
      (await post("/session/card", { cardNumber: m.card, password: GOOD }))
        .status,
    ).toBe(401);
  });

  it("answers before the message goes, where work can be put off", async () => {
    const put: Promise<unknown>[] = [];
    let mailed = 0;
    const m = await apiHarness({
      defer: (work) => {
        put.push(work);
      },
      sendNotice: async () => {
        await new Promise((r) => setTimeout(r, 300));
        mailed++;
      },
    });
    try {
      const { member: row, user: users } = await import("@kosha/db");
      const { eq: is } = await import("drizzle-orm");
      // Give one of the seeded members what a registered one has: a user and a confirmed address.
      await m.db
        .insert(users)
        .values({ id: "u-reset", name: "R", email: "u-reset@card.invalid" });
      await m.db
        .update(row)
        .set({
          userId: "u-reset",
          email: "x@example.test",
          emailVerifiedAt: new Date(),
        })
        .where(is(row.cardNumber, "CL-S-24-0200"));
      const r = await m.call("POST", "/session/reset", {
        body: { cardNumber: "CL-S-24-0200" },
      });
      expect(r.status).toBe(202);
      // Answered while the message is still on its way.
      expect([put.length, mailed]).toEqual([1, 0]);
      await put[0];
      expect(mailed).toBe(1);
    } finally {
      await m.close();
    }
  });

  it("limits how many messages one card can ask for", async () => {
    const m = await apiHarness({
      rateLimiter: new MemoryRateLimiter(),
      sendNotice: async () => {},
    });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 5; i++)
        statuses.push(
          (
            await m.call("POST", "/session/reset", {
              body: { cardNumber: "CL-S-24-0142" },
            })
          ).status,
        );
      expect(statuses).toEqual([202, 202, 202, 202, 429]);
    } finally {
      await m.close();
    }
  });

  it("says so when the library sends no email", async () => {
    const off = await apiHarness();
    try {
      const r = await off.call("POST", "/session/reset", {
        body: { cardNumber: "S27-00000" },
      });
      expect(r.status).toBe(409);
      expect(r.json.code).toBe("email_off");
    } finally {
      await off.close();
    }
  });

  it("closes a member's own account with their password, and takes the cookie away", async () => {
    const m = await member("Leaving Soon");
    const wrong = await post(
      "/me/close",
      { password: "not it at all" },
      m.cookie,
    );
    expect(wrong.status).toBe(422);
    const closed = await post("/me/close", { password: GOOD }, m.cookie);
    expect(closed.json).toEqual({ closed: true });
    expect(
      (await h.call("GET", "/loans", { cookie: m.cookie, headers: NORTH }))
        .status,
    ).toBe(401);
    expect(
      (await post("/session/card", { cardNumber: m.card, password: GOOD }))
        .status,
    ).toBe(401);
    expect((await ledgerOf(m.id)).status).toBe(404);
  });

  it("lets staff close a member's account, and never the only admin's", async () => {
    const m = await member("Closed By Staff");
    const other = await member("Not Staff");
    expect(
      (await post(`/desk/members/${m.id}/close`, undefined, other.cookie))
        .status,
    ).toBe(403);
    const r = await post(
      `/desk/members/${m.id}/close`,
      undefined,
      admin.cookie,
    );
    expect(r.json).toEqual({ closed: true });
    // Nobody closes their own account by the desk's route, which asks for no password.
    expect(
      (await post(`/desk/members/${other.id}/close`, undefined, other.cookie))
        .status,
    ).toBe(403);
    const self = await h.call("GET", "/session", {
      cookie: admin.cookie,
      headers: NORTH,
    });
    const own = await post(
      `/desk/members/${self.json.member.id}/close`,
      undefined,
      admin.cookie,
    );
    expect(own.status).toBe(409);
    // The same id written in capitals is the same account.
    expect(
      (
        await post(
          `/desk/members/${self.json.member.id.toUpperCase()}/close`,
          undefined,
          admin.cookie,
        )
      ).status,
    ).not.toBe(200);
    expect(
      (
        await h.call("GET", "/session", {
          cookie: admin.cookie,
          headers: NORTH,
        })
      ).json.signedIn,
    ).toBe(true);
    expect(own.json.detail).toMatch(/from Privacy/);
    const me = await post("/me/close", { password: GOOD }, admin.cookie);
    expect(me.status).toBe(409);
    expect(me.json.detail).toMatch(/only admin/);
  });
});

describe("the demo library", () => {
  it("keeps its personas and takes no registrations", async () => {
    const ravi = await h.signIn("ravi");
    const r = await h.call("POST", "/desk/members", {
      cookie: ravi.cookie,
      body: { displayName: "X", memberType: "student" },
    });
    expect(r.status).toBe(409);
    expect(r.json.detail).toMatch(/demo/);
    const aisha = await h.signIn("aisha");
    const p = await h.call("POST", "/me/password", {
      cookie: aisha.cookie,
      body: { current: "x", next: GOOD },
    });
    expect(p.status).toBe(409);
  });
});

describe("guards", () => {
  it("limits sign-in tries per address, and is in the API description", async () => {
    const m = await apiHarness({ rateLimiter: new MemoryRateLimiter() });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++)
        statuses.push(
          (
            await m.call("POST", "/session/card", {
              body: { cardNumber: "S27-00000", password: "whatever it is" },
            })
          ).status,
        );
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses[10]).toBe(429);
      const paths = Object.keys(
        (await m.call("GET", "/openapi.json")).json.paths,
      );
      expect(paths).toEqual(
        expect.arrayContaining([
          "/api/v1/session/card",
          "/api/v1/session/setup",
          "/api/v1/me/password",
          "/api/v1/desk/members",
          "/api/v1/desk/members/{id}/setup-code",
        ]),
      );
    } finally {
      await m.close();
    }
  });

  it("really hashes: Better Auth's scrypt, salted, and checks against it", async () => {
    const a = await scrypt.hash(GOOD);
    const b = await scrypt.hash(GOOD);
    expect(a).not.toBe(b);
    expect(a).not.toContain(GOOD);
    expect(await scrypt.verify(GOOD, a)).toBe(true);
    expect(await scrypt.verify("something else", a)).toBe(false);
  });
});
