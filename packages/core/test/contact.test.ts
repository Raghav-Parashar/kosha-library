import {
  account,
  auditLog,
  copy,
  edition,
  fine,
  hold,
  loan,
  member,
  notification,
  readingLog,
  session,
  user,
} from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changePassword,
  closeAccount,
  confirmEmail,
  confirmPassword,
  contactOf,
  createFirstAdmin,
  issueSetupCode,
  type Passwords,
  redeemSetupCode,
  registerMember,
  removeEmail,
  requestEmail,
  requestPasswordReset,
  SIGN_IN,
  signInWithCard,
} from "../src/accounts";
import type { Actor } from "../src/actor";
import { deliverNotifications, type Message } from "../src/daily";
import { createLibrary } from "../src/libraries";
import { seededDb } from "./helpers";

const passwords: Passwords = {
  hash: async (p) => `hashed:${p}`,
  verify: async (p, h) => h === `hashed:${p}`,
};
const GOOD = "four quiet reading rooms";
const ORIGIN = "https://north.example.org";
const now = new Date("2027-01-10T06:00:00Z");
const later = (ms: number) => new Date(now.getTime() + ms);

let t: Awaited<ReturnType<typeof seededDb>>;
let libraryId: string;
let admin: Actor;
let librarian: Actor;
let sent: Message[] = [];
const send = async (m: Message) => {
  sent.push(m);
};
const actorOf = async (id: string): Promise<Actor> => {
  const [m] = await t.db.select().from(member).where(eq(member.id, id));
  if (!m?.userId) throw new Error("no member");
  return {
    userId: m.userId,
    memberId: m.id,
    libraryId: m.libraryId,
    role: m.role,
    ageBand: m.ageBand,
  };
};
/** A registered member with a password. */
async function joined(name: string, by: Actor = librarian) {
  const r = await registerMember(t.db, by, {
    displayName: name,
    memberType: "student",
    now,
  });
  await redeemSetupCode(t.db, passwords, {
    libraryId,
    cardNumber: r.member.cardNumber,
    code: r.setupCode,
    password: GOOD,
    now,
  });
  return { card: r.member.cardNumber, me: await actorOf(r.member.id) };
}
const tokenIn = (m: Message | undefined) =>
  /#(\S+)/.exec(m?.text ?? "")?.[1] ?? "";
async function withEmail(name: string, address: string) {
  const who = await joined(name);
  await requestEmail(t.db, who.me, {
    email: address,
    origin: ORIGIN,
    send,
    now,
  });
  await confirmEmail(t.db, { libraryId, token: tokenIn(sent.at(-1)), now });
  return who;
}

beforeAll(async () => {
  t = await seededDb();
  libraryId = (await createLibrary(t.db, { slug: "north", name: "North" })).id;
  const first = await createFirstAdmin(t.db, {
    libraryId,
    displayName: "Asha Admin",
    now,
  });
  admin = await actorOf(first.member.id);
  const lib = await registerMember(t.db, admin, {
    displayName: "Leela Librarian",
    memberType: "staff",
    role: "librarian",
    now,
  });
  librarian = await actorOf(lib.member.id);
});
afterAll(() => t.close());

describe("a member's email", () => {
  it("counts only once its link is opened, and the link works once", async () => {
    const { me } = await joined("Meera");
    sent = [];
    const pending = await requestEmail(t.db, me, {
      email: " meera@example.org ",
      origin: ORIGIN,
      send,
      now,
    });
    expect(pending).toEqual({ email: null, pending: "meera@example.org" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "meera@example.org" });
    expect(sent[0]?.text).toContain(`${ORIGIN}/verify-email#`);
    const token = tokenIn(sent[0]);
    const [row] = await t.db
      .select()
      .from(member)
      .where(eq(member.id, me.memberId));
    expect(JSON.stringify(row)).not.toContain(token);

    await expect(
      confirmEmail(t.db, { libraryId: t.summary.libraryId, token, now }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    await expect(
      confirmEmail(t.db, { libraryId, token, now: later(SIGN_IN.emailLinkMs) }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    await confirmEmail(t.db, { libraryId, token, now });
    expect(await contactOf(t.db, me)).toEqual({
      email: "meera@example.org",
      pending: null,
    });
    await expect(confirmEmail(t.db, { libraryId, token, now })).rejects.toThrow(
      /run out/,
    );
    // Asking to change it tells the old address, and the old one stays until the new is confirmed.
    sent = [];
    await requestEmail(t.db, me, {
      email: "new@example.org",
      origin: ORIGIN,
      send,
      now,
    });
    expect(sent.map((m) => m.to)).toEqual([
      "meera@example.org",
      "new@example.org",
    ]);
    expect(sent[0]?.text).not.toContain("new@example.org");
    expect((await contactOf(t.db, me, now)).email).toBe("meera@example.org");
    expect(await removeEmail(t.db, me)).toEqual({ email: null, pending: null });
  });

  it("refuses nonsense, forgets an address it couldn't write to, and isn't for demo readers", async () => {
    const { me } = await joined("Kabir");
    const ask = (email: string, s = send) =>
      requestEmail(t.db, me, { email, origin: ORIGIN, send: s, now });
    for (const bad of ["nope", "a@b", "a b@c.org", `${"x".repeat(250)}@c.org`])
      await expect(ask(bad)).rejects.toMatchObject({
        code: "validation_failed",
      });
    await expect(
      ask("kabir@example.org", async () => {
        throw new Error("refused");
      }),
    ).rejects.toThrow(/couldn’t be sent/);
    expect(await contactOf(t.db, me)).toEqual({ email: null, pending: null });
    // The password proved a moment ago must still be the one that stands.
    const proven = await confirmPassword(t.db, passwords, me, GOOD, now);
    await changePassword(t.db, passwords, me, {
      current: GOOD,
      next: "changed in the same moment",
      now,
    });
    await expect(
      requestEmail(t.db, me, {
        email: "late@example.org",
        origin: ORIGIN,
        send,
        proven,
        now,
      }),
    ).rejects.toThrow(/sign-in has changed/);
    expect(await contactOf(t.db, me, now)).toEqual({
      email: null,
      pending: null,
    });
    // The same stale proof removes no address and closes no account.
    await expect(removeEmail(t.db, me, send, proven)).rejects.toThrow(
      /sign-in has changed/,
    );
    await expect(closeAccount(t.db, me, { proven, now })).rejects.toThrow(
      /sign-in has changed/,
    );
    // And a password changed while the old one was being checked is not overwritten.
    const racing: Passwords = {
      hash: passwords.hash,
      verify: async (p, h) => {
        const ok = await passwords.verify(p, h);
        await t.db
          .update(account)
          .set({ password: "hashed:the owner got there first" })
          .where(eq(account.userId, me.userId));
        return ok;
      },
    };
    await expect(
      changePassword(t.db, racing, me, {
        current: "changed in the same moment",
        next: "the intruder's choice",
        now,
      }),
    ).rejects.toThrow(/sign-in has changed/);
    const [kept] = await t.db
      .select()
      .from(account)
      .where(eq(account.userId, me.userId));
    expect(kept?.password).toBe("hashed:the owner got there first");
    await expect(
      requestEmail(t.db, t.aisha, {
        email: "a@example.org",
        origin: ORIGIN,
        send,
        now,
      }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });

  it("is where notices go, and nowhere before it is confirmed", async () => {
    const { me } = await withEmail("Zoya", "zoya@example.org");
    const other = await joined("Unconfirmed");
    await requestEmail(t.db, other.me, {
      email: "other@example.org",
      origin: ORIGIN,
      send,
      now,
    });
    const [e] = await t.db
      .insert(edition)
      .values({ libraryId, workId: "kosha:godaan", title: "Godaan" })
      .returning();
    const [c] = await t.db
      .insert(copy)
      .values({
        libraryId,
        editionId: e?.id as string,
        accessionNo: "N1",
        barcode: "N1",
        shelf: "A",
      })
      .returning();
    for (const who of [me, other.me]) {
      const [l] = await t.db
        .insert(loan)
        .values({
          libraryId,
          copyId: c?.id as string,
          memberId: who.memberId,
          issuedAt: later(-30 * 86_400_000),
          dueAt: later(-86_400_000),
          returnedAt: who === me ? null : now,
        })
        .returning();
      await t.db.insert(notification).values({
        libraryId,
        memberId: who.memberId,
        kind: "overdue",
        payload: { loanId: l?.id },
      });
    }
    sent = [];
    const r = await deliverNotifications(t.db, { libraryId, now, send });
    expect(sent.map((m) => m.to)).toEqual(["zoya@example.org"]);
    expect(r).toMatchObject({ sent: 1, skipped: 1 });
    await t.db.delete(loan).where(eq(loan.libraryId, libraryId));
  });
});

describe("a forgotten password", () => {
  it("sends a link that sets a new one, and leaves the old one working until then", async () => {
    const { card } = await withEmail("Priya", "priya@example.org");
    sent = [];
    await requestPasswordReset(t.db, {
      libraryId,
      cardNumber: card.toLowerCase(),
      origin: ORIGIN,
      send,
      now,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("priya@example.org");
    const [, hash] = /sign-in\?setup#(\S+)/.exec(sent[0]?.text ?? "") ?? [];
    const q = new URLSearchParams(hash);
    expect(q.get("card")).toBe(card);
    const signIn = (password: string) =>
      signInWithCard(t.db, passwords, {
        libraryId,
        cardNumber: card,
        password,
        now,
      });
    expect(await signIn(GOOD)).toBeTruthy();
    const redeem = (at: Date) =>
      redeemSetupCode(t.db, passwords, {
        libraryId,
        cardNumber: card,
        code: q.get("code") as string,
        password: "a wholly new password",
        now: at,
      });
    await expect(redeem(later(SIGN_IN.resetLinkMs))).rejects.toMatchObject({
      code: "sign_in_failed",
    });
    await redeem(now);
    await expect(signIn(GOOD)).rejects.toMatchObject({
      code: "sign_in_failed",
    });
    expect(await signIn("a wholly new password")).toBeTruthy();
  });

  it("is shut off by the desk: a new setup code removes the address, and no link replaces the code", async () => {
    const { card, me } = await withEmail("Lost Card", "lost@example.org");
    // Someone holding the session asks for a new address, and for a link.
    await requestEmail(t.db, me, {
      email: "thief@example.org",
      origin: ORIGIN,
      send,
      now,
    });
    const pendingToken = tokenIn(sent.at(-1));
    const desk = await issueSetupCode(t.db, librarian, me.memberId, now);
    expect(await contactOf(t.db, me, now)).toEqual({
      email: null,
      pending: null,
    });
    await expect(
      confirmEmail(t.db, { libraryId, token: pendingToken, now }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    sent = [];
    await requestPasswordReset(t.db, {
      libraryId,
      cardNumber: card,
      origin: ORIGIN,
      send,
      now,
    });
    expect(sent).toEqual([]);
    // The desk's code still works.
    expect(
      await redeemSetupCode(t.db, passwords, {
        libraryId,
        cardNumber: card,
        code: desk.setupCode,
        password: "back in my own hands",
        now,
      }),
    ).toBeTruthy();
  });

  it("a changed password ends a waiting link and an unconfirmed address", async () => {
    const { card, me } = await withEmail("Careful", "careful@example.org");
    sent = [];
    await requestPasswordReset(t.db, {
      libraryId,
      cardNumber: card,
      origin: ORIGIN,
      send,
      now,
    });
    const q = new URLSearchParams(
      /sign-in\?setup#(\S+)/.exec(sent[0]?.text ?? "")?.[1],
    );
    await requestEmail(t.db, me, {
      email: "other@example.org",
      origin: ORIGIN,
      send,
      now,
    });
    const pendingToken = tokenIn(sent.at(-1));
    await changePassword(t.db, passwords, me, {
      current: GOOD,
      next: "changed by its owner",
      now,
    });
    await expect(
      redeemSetupCode(t.db, passwords, {
        libraryId,
        cardNumber: card,
        code: q.get("code") as string,
        password: "an intruder's password",
        now,
      }),
    ).rejects.toMatchObject({ code: "sign_in_failed" });
    await expect(
      confirmEmail(t.db, { libraryId, token: pendingToken, now }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    // Removing the address tells it, and ends a password link already sent there.
    sent = [];
    await requestPasswordReset(t.db, {
      libraryId,
      cardNumber: card,
      origin: ORIGIN,
      send,
      now,
    });
    const link = new URLSearchParams(
      /sign-in\?setup#(\S+)/.exec(sent[0]?.text ?? "")?.[1],
    );
    sent = [];
    await removeEmail(t.db, me, send);
    expect(sent.map((m) => m.to)).toEqual(["careful@example.org"]);
    await expect(
      redeemSetupCode(t.db, passwords, {
        libraryId,
        cardNumber: card,
        code: link.get("code") as string,
        password: "an intruder's password",
        now,
      }),
    ).rejects.toMatchObject({ code: "sign_in_failed" });
  });

  it("says and sends nothing for an unknown card or one with no confirmed address", async () => {
    const { card } = await joined("No Email");
    const asked = () =>
      t.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, "member.reset_requested"));
    const before = (await asked()).length;
    sent = [];
    for (const cardNumber of [card, "S27-99999", "CL-S-24-0142"])
      await requestPasswordReset(t.db, {
        libraryId,
        cardNumber,
        origin: ORIGIN,
        send,
        now,
      });
    expect(sent).toEqual([]);
    expect(await asked()).toHaveLength(before);
  });
});

describe("closing an account", () => {
  it("removes the member and their records, and passes a waiting book on", async () => {
    const { me, card } = await withEmail("Leaving", "leaving@example.org");
    const next = await joined("Next In Line");
    const [e] = await t.db
      .insert(edition)
      .values({ libraryId, workId: "kosha:the-guide", title: "The Guide" })
      .returning();
    const [c] = await t.db
      .insert(copy)
      .values({
        libraryId,
        editionId: e?.id as string,
        accessionNo: "N2",
        barcode: "N2",
        shelf: "A",
        status: "on_hold_shelf",
      })
      .returning();
    const editionId = e?.id as string;
    await t.db.insert(hold).values([
      {
        libraryId,
        memberId: me.memberId,
        editionId,
        status: "ready",
        copyId: c?.id as string,
        readyAt: now,
        readyUntil: later(3 * 86_400_000),
        createdAt: later(-2 * 86_400_000),
      },
      {
        libraryId,
        memberId: next.me.memberId,
        editionId,
        status: "waiting",
        createdAt: later(-86_400_000),
      },
    ]);
    const [returned] = await t.db
      .insert(loan)
      .values({
        libraryId,
        copyId: c?.id as string,
        memberId: me.memberId,
        issuedAt: later(-20 * 86_400_000),
        dueAt: later(-6 * 86_400_000),
        returnedAt: later(-7 * 86_400_000),
      })
      .returning();
    await t.db.insert(fine).values({
      libraryId,
      memberId: me.memberId,
      loanId: returned?.id as string,
      amountPaise: 400,
      rule: {},
      status: "paid",
    });
    await t.db.insert(readingLog).values({
      libraryId,
      memberId: me.memberId,
      editionId,
      workId: "kosha:the-guide",
      borrowedAt: later(-20 * 86_400_000),
      returnedAt: later(-7 * 86_400_000),
    });
    await t.db.insert(session).values({
      id: "s-leaving",
      token: "tok-leaving",
      userId: me.userId,
      expiresAt: later(86_400_000),
    });

    expect(await closeAccount(t.db, me, { now })).toEqual({ closed: true });
    expect(
      await t.db.select().from(member).where(eq(member.id, me.memberId)),
    ).toEqual([]);
    expect(
      await t.db
        .select()
        .from(readingLog)
        .where(eq(readingLog.memberId, me.memberId)),
    ).toEqual([]);
    expect(
      await t.db.select().from(fine).where(eq(fine.memberId, me.memberId)),
    ).toEqual([]);
    expect(
      await t.db.select().from(user).where(eq(user.id, me.userId)),
    ).toEqual([]);
    expect(
      await t.db.select().from(session).where(eq(session.userId, me.userId)),
    ).toEqual([]);
    const [kept] = await t.db
      .select()
      .from(loan)
      .where(eq(loan.id, returned?.id as string));
    expect(kept?.memberId).toBeNull();
    const [theirs] = await t.db
      .select()
      .from(hold)
      .where(eq(hold.memberId, next.me.memberId));
    expect(theirs).toMatchObject({ status: "ready", copyId: c?.id });
    await expect(
      signInWithCard(t.db, passwords, {
        libraryId,
        cardNumber: card,
        password: GOOD,
        now,
      }),
    ).rejects.toMatchObject({ code: "sign_in_failed" });
    const log = JSON.stringify(
      await t.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, "member.closed")),
    );
    expect(log).not.toMatch(/Leaving|leaving@/);
  });

  it("waits for books to come back and fines to be settled", async () => {
    const { me } = await joined("Borrower");
    const [c] = await t.db
      .select()
      .from(copy)
      .where(eq(copy.accessionNo, "N1"));
    const [l] = await t.db
      .insert(loan)
      .values({
        libraryId,
        copyId: c?.id as string,
        memberId: me.memberId,
        issuedAt: now,
        dueAt: later(14 * 86_400_000),
      })
      .returning();
    await expect(closeAccount(t.db, me, { now })).rejects.toThrow(/still out/);
    await t.db
      .update(loan)
      .set({ returnedAt: now })
      .where(eq(loan.id, l?.id as string));
    await t.db.insert(fine).values({
      libraryId,
      memberId: me.memberId,
      loanId: l?.id as string,
      amountPaise: 200,
      rule: {},
      status: "open",
    });
    await expect(closeAccount(t.db, me, { now })).rejects.toThrow(/open fines/);
    await t.db
      .update(fine)
      .set({ status: "waived" })
      .where(eq(fine.memberId, me.memberId));
    expect(await closeAccount(t.db, me, { now })).toEqual({ closed: true });
  });

  it("is the member's own to do, or staff's; a colleague's only an admin's; never the last admin's", async () => {
    const a = await joined("A");
    const b = await joined("B");
    await expect(
      closeAccount(t.db, a.me, { memberId: b.me.memberId }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      closeAccount(t.db, librarian, { memberId: admin.memberId }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      closeAccount(t.db, librarian, { memberId: t.aisha.memberId }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(closeAccount(t.db, t.aisha)).rejects.toThrow(/demo/);
    await expect(closeAccount(t.db, admin)).rejects.toThrow(/only admin/);
    // The desk's way never closes the caller's own account: that takes a password.
    await expect(
      closeAccount(t.db, a.me, { memberId: a.me.memberId }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      closeAccount(t.db, librarian, { memberId: librarian.memberId }),
    ).rejects.toThrow(/from Privacy/);
    expect(
      await closeAccount(t.db, librarian, { memberId: b.me.memberId }),
    ).toEqual({ closed: true });
    await expect(
      confirmPassword(t.db, passwords, a.me, "not it", now),
    ).rejects.toThrow(/password is wrong/);
    await confirmPassword(t.db, passwords, a.me, GOOD, now);
  });
});
