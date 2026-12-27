import { account, auditLog, member, session } from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changePassword,
  createFirstAdmin,
  issueSetupCode,
  type Passwords,
  passwordProblem,
  redeemSetupCode,
  registerMember,
  SIGN_IN,
  signInState,
  signInWithCard,
} from "../src/accounts";
import type { Actor } from "../src/actor";
import { createLibrary } from "../src/libraries";
import { seededDb } from "./helpers";

// Plain enough to read in a failing test, and never equal to the password itself.
const passwords: Passwords = {
  hash: async (p) => `hashed:${p}`,
  verify: async (p, h) => h === `hashed:${p}`,
};
const GOOD = "four quiet reading rooms";
const now = new Date("2027-01-10T06:00:00Z");
const later = (ms: number) => new Date(now.getTime() + ms);

let t: Awaited<ReturnType<typeof seededDb>>;
let libraryId: string;
let admin: Actor;
let librarian: Actor;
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

const register = (name = "Meera Member") =>
  registerMember(t.db, librarian, {
    displayName: name,
    memberType: "student",
    now,
  });
const signIn = (cardNumber: string, password: string, at = now) =>
  signInWithCard(t.db, passwords, { libraryId, cardNumber, password, now: at });
const redeem = (cardNumber: string, code: string, password = GOOD, at = now) =>
  redeemSetupCode(t.db, passwords, {
    libraryId,
    cardNumber,
    code,
    password,
    now: at,
  });

describe("passwordProblem", () => {
  it("asks for length, not symbols", () => {
    expect(passwordProblem("short", "S27-00001")).toMatch(/at least 10/);
    expect(passwordProblem(GOOD, "S27-00001")).toBeNull();
    expect(passwordProblem("aaaaaaaaaaaa", "S27-00001")).toMatch(/guess/);
    expect(passwordProblem("Password123", "S27-00001")).toMatch(/guess/);
    expect(passwordProblem("my s27-00001 card", "S27-00001")).toMatch(/card/);
    expect(passwordProblem("x".repeat(129), "S27-00001")).toMatch(/at most/);
  });
});

describe("registering", () => {
  it("makes a card and a code that is kept only as a hash", async () => {
    const r = await register();
    expect(r.member.cardNumber).toMatch(/^S27-\d{5}$/);
    expect(r.setupCode).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect(r.expiresAt).toEqual(later(SIGN_IN.setupCodeMs));
    const [row] = await t.db
      .select()
      .from(member)
      .where(eq(member.id, r.member.id));
    expect(JSON.stringify(row)).not.toContain(r.setupCode.replace("-", ""));
    expect(JSON.stringify(await t.db.select().from(auditLog))).not.toContain(
      r.setupCode,
    );
    expect(await signInState(t.db, row as never, now)).toMatchObject({
      state: "code",
    });
  });

  it("is for staff, and only an admin makes staff", async () => {
    const m = await actorOf((await register()).member.id);
    await expect(
      registerMember(t.db, m, { displayName: "X", memberType: "student" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      registerMember(t.db, librarian, {
        displayName: "X",
        memberType: "staff",
        role: "admin",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("takes a printed card's number once, and refuses a bad one", async () => {
    const given = {
      displayName: "Card Holder",
      memberType: "faculty",
    } as const;
    const r = await registerMember(t.db, librarian, {
      ...given,
      cardNumber: " nc-f-0042 ",
    });
    expect(r.member.cardNumber).toBe("NC-F-0042");
    await expect(
      registerMember(t.db, librarian, { ...given, cardNumber: "NC-F-0042" }),
    ).rejects.toThrow(/already in use/);
    await expect(
      registerMember(t.db, librarian, { ...given, cardNumber: "a b!" }),
    ).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("is refused in the demo library, and a first admin only in an empty one", async () => {
    await expect(
      registerMember(t.db, t.ravi, { displayName: "X", memberType: "student" }),
    ).rejects.toThrow(/demo/);
    await expect(
      createFirstAdmin(t.db, { libraryId, displayName: "Second" }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });
});

describe("the setup code", () => {
  it("sets the password once, however it is typed, and signs in", async () => {
    const r = await register();
    const card = r.member.cardNumber;
    await expect(signIn(card, GOOD)).rejects.toMatchObject({
      code: "sign_in_failed",
    });
    const typed = ` ${r.setupCode.toLowerCase().replace("-", " ")} `;
    const done = await redeem(card.toLowerCase(), typed);
    expect(done).toMatchObject({ memberId: r.member.id, role: "member" });
    expect(await signIn(card, GOOD)).toEqual(done);
    await expect(
      redeem(card, r.setupCode, "another long password"),
    ).rejects.toMatchObject({
      code: "sign_in_failed",
    });
    const [a] = await t.db
      .select()
      .from(account)
      .where(eq(account.userId, done.userId));
    expect(a?.password).toBe(`hashed:${GOOD}`);
  });

  it("runs out, is refused for a weak password, and doesn't work at another library", async () => {
    const r = await register();
    const card = r.member.cardNumber;
    await expect(redeem(card, r.setupCode, "short")).rejects.toMatchObject({
      code: "validation_failed",
    });
    await expect(
      redeem(card, r.setupCode, GOOD, later(SIGN_IN.setupCodeMs)),
    ).rejects.toMatchObject({ code: "sign_in_failed" });
    await expect(
      redeemSetupCode(t.db, passwords, {
        libraryId: t.summary.libraryId,
        cardNumber: card,
        code: r.setupCode,
        password: GOOD,
        now,
      }),
    ).rejects.toMatchObject({ code: "sign_in_failed" });
    expect(await redeem(card, r.setupCode)).toBeTruthy();
  });

  it("a new one ends the old password and every session at once", async () => {
    const r = await register();
    const card = r.member.cardNumber;
    const { userId } = await redeem(card, r.setupCode);
    await t.db.insert(session).values({
      id: "s-old",
      token: "tok-old",
      userId,
      expiresAt: later(86_400_000),
    });
    const again = await issueSetupCode(t.db, librarian, r.member.id, now);
    expect(again.setupCode).not.toBe(r.setupCode);
    expect(
      await t.db.select().from(session).where(eq(session.userId, userId)),
    ).toEqual([]);
    await expect(signIn(card, GOOD)).rejects.toMatchObject({
      code: "sign_in_failed",
    });
    await redeem(card, again.setupCode, "a brand new long password");
    expect(await signIn(card, "a brand new long password")).toBeTruthy();
  });

  it("can't be issued by a member, for staff by a librarian, across libraries or for the demo", async () => {
    const r = await register();
    const m = await actorOf(r.member.id);
    await expect(issueSetupCode(t.db, m, r.member.id)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      issueSetupCode(t.db, librarian, admin.memberId),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      issueSetupCode(t.db, librarian, t.aisha.memberId),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      issueSetupCode(t.db, t.ravi, t.aisha.memberId),
    ).rejects.toThrow(/demo/);
    expect(await issueSetupCode(t.db, admin, librarian.memberId)).toBeTruthy();
  });
});

describe("wrong tries", () => {
  it("lock the card for a while, then let the right password in", async () => {
    const r = await register();
    const card = r.member.cardNumber;
    await redeem(card, r.setupCode);
    for (let i = 0; i < SIGN_IN.maxFailures; i++)
      await expect(signIn(card, "wrong wrong wrong")).rejects.toMatchObject({
        code: "sign_in_failed",
      });
    await expect(signIn(card, GOOD)).rejects.toMatchObject({
      code: "sign_in_locked",
      message: expect.stringMatching(/15 minutes/),
    });
    expect(await signIn(card, GOOD, later(SIGN_IN.lockMs))).toBeTruthy();
    // A success clears the count: four more wrong tries don't lock.
    for (let i = 0; i < SIGN_IN.maxFailures - 1; i++)
      await signIn(card, "nope nope nope", later(SIGN_IN.lockMs)).catch(
        () => {},
      );
    expect(await signIn(card, GOOD, later(SIGN_IN.lockMs))).toBeTruthy();
  });

  it("count for setup codes too, and an unknown card says nothing different", async () => {
    const r = await register();
    for (let i = 0; i < SIGN_IN.maxFailures; i++)
      await expect(
        redeem(r.member.cardNumber, "AAAAA-AAAAA"),
      ).rejects.toMatchObject({ code: "sign_in_failed" });
    await expect(
      redeem(r.member.cardNumber, r.setupCode),
    ).rejects.toMatchObject({ code: "sign_in_locked" });
    const known = await signIn(
      r.member.cardNumber,
      GOOD,
      later(SIGN_IN.lockMs),
    ).catch((e) => e.message);
    const unknown = await signIn("S27-99999", GOOD).catch((e) => e.message);
    expect(unknown).toBe(known);
  });
});

describe("changing a password", () => {
  it("needs the current one, keeps this session and ends the others", async () => {
    const r = await register();
    const card = r.member.cardNumber;
    const { userId } = await redeem(card, r.setupCode);
    const me = await actorOf(r.member.id);
    await t.db.insert(session).values(
      ["here", "elsewhere"].map((id) => ({
        id: `s-${id}-${userId}`,
        token: `tok-${id}-${userId}`,
        userId,
        expiresAt: later(86_400_000),
      })),
    );
    const change = (current: string, next: string) =>
      changePassword(t.db, passwords, me, {
        current,
        next,
        keepSessionId: `s-here-${userId}`,
        now,
      });
    await expect(change("not it at all", "new long password")).rejects.toThrow(
      /current password/,
    );
    await expect(change(GOOD, "short")).rejects.toThrow(/at least/);
    await expect(change(GOOD, GOOD)).rejects.toThrow(/haven’t been using/);
    await change(GOOD, "new long password");
    expect(
      (await t.db.select().from(session).where(eq(session.userId, userId))).map(
        (s) => s.id,
      ),
    ).toEqual([`s-here-${userId}`]);
    expect(await signIn(card, "new long password")).toBeTruthy();
    await expect(
      changePassword(t.db, passwords, t.aisha, { current: "x", next: GOOD }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });
});
