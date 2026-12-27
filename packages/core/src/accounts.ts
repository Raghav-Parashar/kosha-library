// Real sign-in: a library card number and a password. A member is registered at the desk and handed a
// one-time setup code; with it they choose their own password, which staff never see. Passwords live
// in Better Auth's `account` table, hashed by the hasher the caller passes in.
import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import {
  account,
  auditLog,
  fine,
  hold,
  library,
  loan,
  member,
  session,
  user,
} from "@kosha/db";
import {
  and,
  count,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import { type Actor, type Role, requireStaff } from "./actor";
import type { AgeBand } from "./ages";
import { audit, type Db, inTransaction, loadLibrary } from "./context";
import type { Sender } from "./daily";
import { cleanText } from "./drafts";
import { DomainError, isUniqueViolation } from "./errors";
import { cancelHold } from "./holds";
import { UUID } from "./pagination";

export interface Passwords {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

export const SIGN_IN = {
  /** Wrong tries in a row before a card is locked, and for how long. */
  maxFailures: 5,
  lockMs: 15 * 60_000,
  setupCodeMs: 7 * 86_400_000,
  /** A link sent by email: to confirm the address, and to choose a new password. */
  emailLinkMs: 86_400_000,
  resetLinkMs: 30 * 60_000,
  passwordMin: 10,
  passwordMax: 128,
} as const;

const CREDENTIAL = "credential";
/** No 0/O, 1/I/L or U: a code is read off a slip and typed by hand. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
const CODE_LENGTH = 10;
const CARD = /^[A-Z0-9][A-Z0-9-]{2,23}$/;
const TOO_COMMON = new Set([
  "1234567890",
  "0123456789",
  "0987654321",
  "1111111111",
  "password12",
  "password123",
  "password1234",
  "qwertyuiop",
  "qwerty12345",
  "iloveyou123",
  "abcdefghij",
  "letmein1234",
  "library1234",
  "kosha12345",
]);

export const normalCard = (card: string) =>
  card.normalize("NFKC").replace(/\s+/g, "").toUpperCase();
const normalCode = (code: string) =>
  code
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
const sha256 = (s: string) => createHash("sha256").update(s).digest();

function codeOf(length: number): string {
  let code = "";
  for (let i = 0; i < length; i++)
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}
function newSetupCode(): string {
  const code = codeOf(CODE_LENGTH);
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Why a password won't do, or null. Length is what counts: no rules about symbols. */
export function passwordProblem(
  password: string,
  cardNumber: string,
): string | null {
  if (password.length < SIGN_IN.passwordMin)
    return `Use at least ${SIGN_IN.passwordMin} characters. A few words together work well.`;
  if (password.length > SIGN_IN.passwordMax)
    return `Use at most ${SIGN_IN.passwordMax} characters.`;
  const plain = password.toLowerCase();
  if (TOO_COMMON.has(plain) || new Set(plain).size < 4)
    return "That password is too easy to guess.";
  if (plain.includes(normalCard(cardNumber).toLowerCase()))
    return "Don’t put your card number in your password.";
  return null;
}

const WRONG = "The card number or password is wrong.";
const WRONG_CODE =
  "That card number and setup code don’t match, or the code has run out. Ask at the desk for a new one.";

function locked(until: Date, now: Date): DomainError {
  const minutes = Math.max(
    1,
    Math.ceil((until.getTime() - now.getTime()) / 60_000),
  );
  return new DomainError(
    "sign_in_locked",
    `Too many wrong tries. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
  );
}

/** Counts a wrong try; at the limit the card locks and the count starts again. */
async function countFailure(db: Db, memberId: string, now: Date) {
  const until = new Date(now.getTime() + SIGN_IN.lockMs).toISOString();
  await db
    .update(member)
    .set({
      failedSignIns: sql`case when ${member.failedSignIns} + 1 >= ${SIGN_IN.maxFailures} then 0 else ${member.failedSignIns} + 1 end`,
      lockedUntil: sql`case when ${member.failedSignIns} + 1 >= ${SIGN_IN.maxFailures} then ${until}::timestamptz else ${member.lockedUntil} end`,
    })
    .where(eq(member.id, memberId));
}

async function memberByCard(db: Db, libraryId: string, cardNumber: string) {
  const [m] = await db
    .select()
    .from(member)
    .where(
      and(
        eq(member.libraryId, libraryId),
        eq(member.cardNumber, normalCard(cardNumber)),
      ),
    );
  return m ?? null;
}

async function passwordHashOf(db: Db, userId: string) {
  const [a] = await db
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, CREDENTIAL)));
  return a?.password ?? null;
}

const CHANGED = "Your sign-in has changed. Sign in again first.";

/**
 * Locks the member's row, the one lock everything about their sign-in waits on, and insists the
 * password that stands is still the one the caller proved a moment ago. A password changed, or a
 * setup code issued, in between means the proof is stale and nothing is written.
 */
async function stillProven(tx: Db, memberId: string, proven: string) {
  const [row] = await tx
    .select({ userId: member.userId })
    .from(member)
    .where(eq(member.id, memberId))
    .for("update");
  const stands = row?.userId ? await passwordHashOf(tx, row.userId) : null;
  if (!stands || stands !== proven)
    throw new DomainError("invalid_state", CHANGED);
}

let decoy: Promise<string> | undefined;
/** An unknown card costs the same time as a wrong password, so timing doesn't say which it was. */
async function burn(passwords: Passwords, password: string) {
  decoy ??= passwords.hash("kosha-no-such-card");
  await passwords.verify(password, await decoy);
}

async function noRealSignInHere(db: Db, libraryId: string) {
  const [lib] = await db
    .select({ isDemo: library.isDemo })
    .from(library)
    .where(eq(library.id, libraryId));
  if (!lib) throw new DomainError("not_found");
  if (lib.isDemo)
    throw new DomainError(
      "invalid_state",
      "The demo library’s members are fixed: it is wiped every night.",
    );
}

export interface SetupCode {
  /** Shown once, to hand over. Only its hash is kept. */
  setupCode: string;
  expiresAt: Date;
}

export interface RegisteredMember extends SetupCode {
  member: {
    id: string;
    displayName: string;
    cardNumber: string;
    memberType: "student" | "faculty" | "staff";
    role: Role;
    ageBand: AgeBand;
  };
}

const TYPE_LETTER = { student: "S", faculty: "F", staff: "L" } as const;

/** The library's first person: nobody is at the desk yet to register them. Scripts only, no Actor. */
export async function createFirstAdmin(
  db: Db,
  input: { libraryId: string; displayName: string; now?: Date },
): Promise<RegisteredMember> {
  const [anyone] = await db
    .select({ id: member.id })
    .from(member)
    .where(eq(member.libraryId, input.libraryId))
    .limit(1);
  if (anyone)
    throw new DomainError(
      "invalid_state",
      "This library already has members; an admin registers the rest at the desk.",
    );
  return insertMember(db, null, {
    libraryId: input.libraryId,
    displayName: input.displayName,
    memberType: "staff",
    role: "admin",
    ageBand: "adult",
    now: input.now ?? new Date(),
  });
}

/**
 * Staff: register a member and get their setup code. Librarians register members; only an admin can
 * register staff, or a librarian could make themself an admin.
 */
export async function registerMember(
  db: Db,
  actor: Actor,
  input: {
    displayName: string;
    memberType: "student" | "faculty" | "staff";
    ageBand?: AgeBand | undefined;
    role?: Role | undefined;
    /** For a card already printed. Without one, Kosha makes a number. */
    cardNumber?: string | undefined;
    now?: Date;
  },
): Promise<RegisteredMember> {
  requireStaff(actor);
  const role = input.role ?? "member";
  if (role !== "member" && actor.role !== "admin")
    throw new DomainError("forbidden", "Only an admin can register staff.");
  await noRealSignInHere(db, actor.libraryId);
  return insertMember(db, actor, {
    libraryId: actor.libraryId,
    displayName: input.displayName,
    memberType: input.memberType,
    role,
    ageBand: input.ageBand ?? "adult",
    cardNumber: input.cardNumber,
    now: input.now ?? new Date(),
  });
}

async function insertMember(
  db: Db,
  actor: Actor | null,
  input: {
    libraryId: string;
    displayName: string;
    memberType: "student" | "faculty" | "staff";
    role: Role;
    ageBand: AgeBand;
    cardNumber?: string | undefined;
    now: Date;
  },
): Promise<RegisteredMember> {
  const displayName = cleanText(input.displayName, 80);
  if (!displayName)
    throw new DomainError("validation_failed", "Give the member’s name.");
  const given = input.cardNumber ? normalCard(input.cardNumber) : undefined;
  if (given !== undefined && !CARD.test(given))
    throw new DomainError(
      "validation_failed",
      "A card number is 3 to 24 letters, digits and hyphens.",
    );
  const setupCode = newSetupCode();
  const expiresAt = new Date(input.now.getTime() + SIGN_IN.setupCodeMs);
  const yy = String(input.now.getUTCFullYear() % 100).padStart(2, "0");

  for (let attempt = 0; ; attempt++) {
    const cardNumber =
      given ??
      `${TYPE_LETTER[input.memberType]}${yy}-${String(randomInt(100_000)).padStart(5, "0")}`;
    try {
      const made = await inTransaction(db, async (tx) => {
        const userId = crypto.randomUUID();
        await tx.insert(user).values({
          id: userId,
          name: displayName,
          // Better Auth wants an address. This one can't receive mail, and is never verified, so
          // no notice is ever sent to it.
          email: `${userId}@card.kosha.invalid`,
        });
        const [m] = await tx
          .insert(member)
          .values({
            libraryId: input.libraryId,
            userId,
            displayName,
            cardNumber,
            role: input.role,
            memberType: input.memberType,
            ageBand: input.ageBand,
            endpaperSeed: randomInt(10_000),
            setupCodeHash: sha256(normalCode(setupCode)).toString("hex"),
            setupCodeExpiresAt: expiresAt,
          })
          .returning();
        if (!m) throw new Error("member not created");
        await tx.insert(auditLog).values({
          libraryId: input.libraryId,
          actorMemberId: actor?.memberId ?? m.id,
          action: "member.registered",
          entity: "member",
          entityId: m.id,
          detail: { role: m.role, memberType: m.memberType },
        });
        return m;
      });
      return {
        member: {
          id: made.id,
          displayName: made.displayName,
          cardNumber: made.cardNumber,
          memberType: made.memberType,
          role: made.role,
          ageBand: made.ageBand,
        },
        setupCode,
        expiresAt,
      };
    } catch (err) {
      if (!isUniqueViolation(err, "member_library_card_uq")) throw err;
      if (given !== undefined)
        throw new DomainError(
          "validation_failed",
          "That card number is already in use.",
        );
      if (attempt >= 5) throw err;
    }
  }
}

/**
 * Staff: a new setup code for a member who can't sign in. Their old password, every open session
 * and their email address stop working at once, so this also shuts out whoever found a lost card's
 * password, with no password link left to let them back in.
 */
export async function issueSetupCode(
  db: Db,
  actor: Actor,
  memberId: string,
  now = new Date(),
): Promise<SetupCode> {
  requireStaff(actor);
  if (!UUID.test(memberId)) throw new DomainError("not_found");
  await noRealSignInHere(db, actor.libraryId);
  const setupCode = newSetupCode();
  const expiresAt = new Date(now.getTime() + SIGN_IN.setupCodeMs);
  await inTransaction(db, async (tx) => {
    const [m] = await tx
      .select()
      .from(member)
      .where(
        and(eq(member.id, memberId), eq(member.libraryId, actor.libraryId)),
      )
      .for("update");
    if (!m) throw new DomainError("not_found");
    // A librarian holding an admin's code would be an admin.
    if (m.role !== "member" && actor.role !== "admin")
      throw new DomainError(
        "forbidden",
        "Only an admin can give staff a new setup code.",
      );
    let userId = m.userId;
    if (userId) {
      await tx
        .delete(account)
        .where(
          and(eq(account.userId, userId), eq(account.providerId, CREDENTIAL)),
        );
      await tx.delete(session).where(eq(session.userId, userId));
    } else {
      // A patron on the books who has never signed in.
      userId = crypto.randomUUID();
      await tx.insert(user).values({
        id: userId,
        name: m.displayName,
        email: `${userId}@card.kosha.invalid`,
      });
    }
    await tx
      .update(member)
      .set({
        userId,
        setupCodeHash: sha256(normalCode(setupCode)).toString("hex"),
        setupCodeExpiresAt: expiresAt,
        failedSignIns: 0,
        lockedUntil: null,
        // Whoever had the card may have pointed its email at themself: the desk's code is now the
        // only way in, and the member adds their address again.
        email: null,
        emailVerifiedAt: null,
        pendingEmail: null,
        emailTokenHash: null,
        emailTokenExpiresAt: null,
      })
      .where(eq(member.id, m.id));
    await audit(tx, actor, "member.setup_code", "member", m.id);
  });
  return { setupCode, expiresAt };
}

export interface SignedIn {
  userId: string;
  memberId: string;
  role: Role;
}

/** No Actor: this is how someone becomes one. `libraryId` is the library whose address was visited. */
export async function signInWithCard(
  db: Db,
  passwords: Passwords,
  input: {
    libraryId: string;
    cardNumber: string;
    password: string;
    now?: Date;
  },
): Promise<SignedIn> {
  const now = input.now ?? new Date();
  const m = await memberByCard(db, input.libraryId, input.cardNumber);
  const hash = m?.userId ? await passwordHashOf(db, m.userId) : null;
  if (!m?.userId || !hash) {
    await burn(passwords, input.password);
    throw new DomainError("sign_in_failed", WRONG);
  }
  if (m.lockedUntil && m.lockedUntil > now) throw locked(m.lockedUntil, now);
  if (!(await passwords.verify(input.password, hash))) {
    await countFailure(db, m.id, now);
    throw new DomainError("sign_in_failed", WRONG);
  }
  if (m.failedSignIns > 0 || m.lockedUntil)
    await db
      .update(member)
      .set({ failedSignIns: 0, lockedUntil: null })
      .where(eq(member.id, m.id));
  return { userId: m.userId, memberId: m.id, role: m.role };
}

/** The setup code is spent, the password set, and anything signed in before is signed out. */
export async function redeemSetupCode(
  db: Db,
  passwords: Passwords,
  input: {
    libraryId: string;
    cardNumber: string;
    code: string;
    password: string;
    now?: Date;
  },
): Promise<SignedIn> {
  const now = input.now ?? new Date();
  const problem = passwordProblem(input.password, input.cardNumber);
  if (problem) throw new DomainError("validation_failed", problem);
  // Hashed before the row is locked: it is slow on purpose.
  const hash = await passwords.hash(input.password);
  const given = sha256(normalCode(input.code));

  const out = await inTransaction(db, async (tx) => {
    const found = await memberByCard(tx, input.libraryId, input.cardNumber);
    if (!found?.userId) return "wrong" as const;
    const [m] = await tx
      .select()
      .from(member)
      .where(eq(member.id, found.id))
      .for("update");
    if (!m?.userId) return "wrong" as const;
    if (m.lockedUntil && m.lockedUntil > now) return m.lockedUntil;
    const kept = m.setupCodeHash ? Buffer.from(m.setupCodeHash, "hex") : null;
    if (
      !kept ||
      !m.setupCodeExpiresAt ||
      m.setupCodeExpiresAt <= now ||
      kept.length !== given.length ||
      !timingSafeEqual(kept, given)
    )
      return { failed: m.id } as const;
    const userId = m.userId;
    await tx
      .delete(account)
      .where(
        and(eq(account.userId, userId), eq(account.providerId, CREDENTIAL)),
      );
    await tx.insert(account).values({
      id: crypto.randomUUID(),
      accountId: userId,
      providerId: CREDENTIAL,
      userId,
      password: hash,
    });
    await tx.delete(session).where(eq(session.userId, userId));
    await tx
      .update(member)
      .set({
        setupCodeHash: null,
        setupCodeExpiresAt: null,
        failedSignIns: 0,
        lockedUntil: null,
        // An address asked for under the old password is not confirmed under the new one.
        pendingEmail: null,
        emailTokenHash: null,
        emailTokenExpiresAt: null,
      })
      .where(eq(member.id, m.id));
    await tx.insert(auditLog).values({
      libraryId: m.libraryId,
      actorMemberId: m.id,
      action: "member.password_set",
      entity: "member",
      entityId: m.id,
      detail: {},
    });
    return { userId, memberId: m.id, role: m.role } satisfies SignedIn;
  });
  if (out === "wrong") throw new DomainError("sign_in_failed", WRONG_CODE);
  if (out instanceof Date) throw locked(out, now);
  if ("failed" in out && typeof out.failed === "string") {
    // Outside the transaction, so the count is kept though the try is refused.
    await countFailure(db, out.failed, now);
    throw new DomainError("sign_in_failed", WRONG_CODE);
  }
  return out as SignedIn;
}

/** The member's own password. Every other session of theirs is signed out. */
export async function changePassword(
  db: Db,
  passwords: Passwords,
  actor: Actor,
  input: {
    current: string;
    next: string;
    keepSessionId?: string | null;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  const [m] = await db
    .select()
    .from(member)
    .where(
      and(eq(member.id, actor.memberId), eq(member.libraryId, actor.libraryId)),
    );
  const hash = m?.userId ? await passwordHashOf(db, m.userId) : null;
  if (!m?.userId || !hash || m.demoPersona)
    throw new DomainError("invalid_state", "This account has no password.");
  if (m.lockedUntil && m.lockedUntil > now) throw locked(m.lockedUntil, now);
  if (!(await passwords.verify(input.current, hash))) {
    await countFailure(db, m.id, now);
    throw new DomainError(
      "validation_failed",
      "Your current password is wrong.",
    );
  }
  const problem = passwordProblem(input.next, m.cardNumber);
  if (problem) throw new DomainError("validation_failed", problem);
  if (input.next === input.current)
    throw new DomainError(
      "validation_failed",
      "Choose a password you haven’t been using.",
    );
  const next = await passwords.hash(input.next);
  const userId = m.userId;
  await inTransaction(db, async (tx) => {
    // The password checked above must still be the one that stands, now that nothing else can
    // change it: otherwise someone who knew the old one could overwrite a change just made.
    await stillProven(tx, m.id, hash);
    await tx
      .update(account)
      .set({ password: next, updatedAt: now })
      .where(
        and(eq(account.userId, userId), eq(account.providerId, CREDENTIAL)),
      );
    await tx
      .delete(session)
      .where(
        input.keepSessionId
          ? and(eq(session.userId, userId), ne(session.id, input.keepSessionId))
          : eq(session.userId, userId),
      );
    await tx
      .update(member)
      .set({
        failedSignIns: 0,
        lockedUntil: null,
        // Links asked for under the old password die with it.
        setupCodeHash: null,
        setupCodeExpiresAt: null,
        pendingEmail: null,
        emailTokenHash: null,
        emailTokenExpiresAt: null,
      })
      .where(eq(member.id, m.id));
    await audit(tx, actor, "member.password_changed", "member", m.id);
  });
}

/** How a member can get in, for the desk: never the password or the code itself. */
export async function signInState(
  db: Db,
  m: {
    userId: string | null;
    setupCodeExpiresAt: Date | null;
    demoPersona: string | null;
  },
  now: Date,
): Promise<{
  state: "demo" | "password" | "code" | "none";
  codeExpires: Date | null;
}> {
  if (m.demoPersona) return { state: "demo", codeExpires: null };
  if (m.setupCodeExpiresAt && m.setupCodeExpiresAt > now)
    return { state: "code", codeExpires: m.setupCodeExpiresAt };
  const has = m.userId ? await passwordHashOf(db, m.userId) : null;
  return { state: has ? "password" : "none", codeExpires: null };
}

// ---------- Email: the member's own, confirmed by a link ----------

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/;

async function myRow(db: Db, actor: Actor) {
  const [m] = await db
    .select()
    .from(member)
    .where(
      and(eq(member.id, actor.memberId), eq(member.libraryId, actor.libraryId)),
    );
  if (!m) throw new DomainError("not_found");
  if (m.demoPersona)
    throw new DomainError(
      "invalid_state",
      "Demo readers are wiped every night: they keep no email or password.",
    );
  return m;
}

export interface Contact {
  /** The confirmed address, where notices go. */
  email: string | null;
  /** An address still waiting for its link to be opened. */
  pending: string | null;
}

export async function contactOf(
  db: Db,
  actor: Actor,
  now = new Date(),
): Promise<Contact> {
  const [m] = await db
    .select()
    .from(member)
    .where(eq(member.id, actor.memberId));
  return {
    email: m?.emailVerifiedAt ? m.email : null,
    pending:
      m?.pendingEmail && m.emailTokenExpiresAt && m.emailTokenExpiresAt > now
        ? m.pendingEmail
        : null,
  };
}

/**
 * The member gives an address; a link goes to it, and only opening the link makes it theirs. Until
 * then nothing is sent there, so a mistyped address gets one message and no more. A confirmed
 * address can receive a password link, so the caller asks for the password first (confirmPassword):
 * a borrowed session alone must not be able to change it.
 */
export async function requestEmail(
  db: Db,
  actor: Actor,
  input: {
    email: string;
    origin: string;
    send: Sender;
    /** What confirmPassword returned: the stored password the caller has just proved they know. */
    proven?: string | undefined;
    now?: Date;
  },
): Promise<Contact> {
  const now = input.now ?? new Date();
  const m = await myRow(db, actor);
  const email = input.email.trim();
  if (email.length > 254 || !EMAIL.test(email))
    throw new DomainError(
      "validation_failed",
      "That doesn’t look like an email address.",
    );
  const lib = await loadLibrary(db, actor.libraryId);
  const token = randomBytes(32).toString("base64url");
  // The token is written under the row's lock, and only while the password the caller has just
  // given still stands: a setup code from the desk, or a changed password, in the same moment wins.
  await inTransaction(db, async (tx) => {
    if (input.proven !== undefined) await stillProven(tx, m.id, input.proven);
    else {
      // No proof passed: at least a password must stand, so a desk reset in the same moment wins.
      const [row] = await tx
        .select({ userId: member.userId })
        .from(member)
        .where(eq(member.id, m.id))
        .for("update");
      if (!row?.userId || !(await passwordHashOf(tx, row.userId)))
        throw new DomainError("invalid_state", CHANGED);
    }
    await tx
      .update(member)
      .set({
        pendingEmail: email,
        emailTokenHash: sha256(token).toString("hex"),
        emailTokenExpiresAt: new Date(now.getTime() + SIGN_IN.emailLinkMs),
      })
      .where(eq(member.id, m.id));
  });
  // Whoever reads the old address hears that a change was asked for, in case it wasn't them.
  if (m.emailVerifiedAt && m.email && m.email !== email)
    await input
      .send({
        id: crypto.randomUUID(),
        to: m.email,
        subject: `A new email address was asked for at ${lib.name}`,
        text: `Someone signed in to your ${lib.name} card asked to change its email address. This address stays until the new one is confirmed.\n\nIf it wasn’t you, change your password on the Privacy page, or ask at the desk for a new setup code.`,
      })
      .catch(() => {});
  try {
    await input.send({
      id: crypto.randomUUID(),
      to: email,
      subject: `Confirm your email for ${lib.name}`,
      // After the #, so the token never reaches a server log.
      text: `Someone, probably you, gave this address to ${lib.name} for their library card.\n\nTo confirm it, open:\n${input.origin}/verify-email#${token}\n\nThe link works for 24 hours. If it wasn’t you, ignore this message: nothing more will be sent.`,
    });
  } catch {
    await db
      .update(member)
      .set({
        pendingEmail: null,
        emailTokenHash: null,
        emailTokenExpiresAt: null,
      })
      .where(eq(member.id, m.id));
    throw new DomainError(
      "invalid_state",
      "The message couldn’t be sent. Try again in a little while.",
    );
  }
  await audit(db, actor, "member.email_requested", "member", m.id);
  return contactOf(db, actor, now);
}

/** No Actor: whoever opens the link has the mailbox. */
export async function confirmEmail(
  db: Db,
  input: { libraryId: string; token: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  const [m] = await db
    .update(member)
    .set({
      email: sql`${member.pendingEmail}`,
      emailVerifiedAt: now,
      pendingEmail: null,
      emailTokenHash: null,
      emailTokenExpiresAt: null,
      // A password link sent to the old address goes with it. It can only be an emailed one: a
      // desk code removes the address, so the two are never waiting together.
      setupCodeHash: null,
      setupCodeExpiresAt: null,
    })
    .where(
      and(
        eq(member.libraryId, input.libraryId),
        eq(member.emailTokenHash, sha256(input.token).toString("hex")),
        sql`${member.emailTokenExpiresAt} > ${now.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: member.id, libraryId: member.libraryId });
  if (!m)
    throw new DomainError(
      "validation_failed",
      "That link has run out, or was already used. Add your address again from Privacy.",
    );
  await db.insert(auditLog).values({
    libraryId: m.libraryId,
    actorMemberId: m.id,
    action: "member.email_confirmed",
    entity: "member",
    entityId: m.id,
    detail: {},
  });
}

export async function removeEmail(
  db: Db,
  actor: Actor,
  send?: Sender,
  /** What confirmPassword returned. */
  proven?: string,
): Promise<Contact> {
  const m = await myRow(db, actor);
  await inTransaction(db, async (tx) => {
    if (proven !== undefined) await stillProven(tx, m.id, proven);
    await tx
      .update(member)
      .set({
        email: null,
        emailVerifiedAt: null,
        pendingEmail: null,
        emailTokenHash: null,
        emailTokenExpiresAt: null,
        // And any password link already sent there (see confirmEmail).
        setupCodeHash: null,
        setupCodeExpiresAt: null,
      })
      .where(eq(member.id, m.id));
    await audit(tx, actor, "member.email_removed", "member", m.id);
  });
  if (send && m.email && m.emailVerifiedAt) {
    const lib = await loadLibrary(db, actor.libraryId);
    await send({
      id: crypto.randomUUID(),
      to: m.email,
      subject: `Your email address was removed at ${lib.name}`,
      text: `Someone signed in to your ${lib.name} card removed this email address. No more notices or password links will come here.\n\nIf it wasn’t you, ask at the desk for a new setup code.`,
    }).catch(() => {});
  }
  return { email: null, pending: null };
}

/**
 * Forgotten password: a link to the member's confirmed address. It says nothing about whether the
 * card exists or has an address, and the old password keeps working until the link is used, so
 * nobody can sign a member out by asking in their name.
 */
export async function requestPasswordReset(
  db: Db,
  input: {
    libraryId: string;
    cardNumber: string;
    origin: string;
    send: Sender;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  const m = await memberByCard(db, input.libraryId, input.cardNumber);
  if (!m?.userId || !m.email || !m.emailVerifiedAt || m.demoPersona) return;
  // A code that outlasts any link came from the desk. Nobody asking from outside may replace it.
  if (
    m.setupCodeExpiresAt &&
    m.setupCodeExpiresAt.getTime() > now.getTime() + SIGN_IN.resetLinkMs
  )
    return;
  const lib = await loadLibrary(db, m.libraryId);
  // Never typed, so it can be long.
  const code = codeOf(24);
  const linkEnds = new Date(now.getTime() + SIGN_IN.resetLinkMs);
  // Written only if nothing changed since the row was read: the same address still confirmed, and
  // no desk code issued in the meantime. Otherwise no message goes.
  const [written] = await db
    .update(member)
    .set({
      setupCodeHash: sha256(normalCode(code)).toString("hex"),
      setupCodeExpiresAt: linkEnds,
    })
    .where(
      and(
        eq(member.id, m.id),
        eq(member.email, m.email),
        isNotNull(member.emailVerifiedAt),
        sql`(${member.setupCodeExpiresAt} is null or ${member.setupCodeExpiresAt} <= ${linkEnds.toISOString()}::timestamptz)`,
      ),
    )
    .returning({ id: member.id });
  if (!written) return;
  await db.insert(auditLog).values({
    libraryId: m.libraryId,
    actorMemberId: m.id,
    action: "member.reset_requested",
    entity: "member",
    entityId: m.id,
    detail: {},
  });
  const link = `${input.origin}/sign-in?setup#card=${encodeURIComponent(m.cardNumber)}&code=${code}`;
  try {
    await input.send({
      id: crypto.randomUUID(),
      to: m.email,
      subject: `Choose a new password for ${lib.name}`,
      text: `Someone, probably you, asked for a new password for your ${lib.name} card.\n\nTo choose one, open:\n${link}\n\nThe link works once, for 30 minutes. If it wasn’t you, ignore this message: your password hasn’t changed.`,
    });
  } catch {
    // Said to nobody: the answer is the same whether or not a message went.
  }
}

// ---------- Closing an account ----------

/**
 * Removes a member and what the library keeps about them: holds, settled fines, reading log,
 * password and sessions. Returned loans stay, linked to nobody. Books still out or fines still open
 * are refused. A member closes their own; staff close a member's, and only an admin a colleague's.
 * Staff can't close their own this way: that takes their password, like anyone's.
 */
export async function closeAccount(
  db: Db,
  actor: Actor,
  input: {
    memberId?: string | undefined;
    /** For one's own account: what confirmPassword returned. */
    proven?: string | undefined;
    now?: Date;
  } = {},
): Promise<{ closed: true }> {
  const now = input.now ?? new Date();
  // Naming a member is the desk's way, for staff and for someone else. One's own account is closed
  // with no name, by a caller that has just asked for the password again (confirmPassword).
  const own = input.memberId === undefined;
  if (!own) {
    requireStaff(actor);
    if (input.memberId === actor.memberId)
      throw new DomainError(
        "invalid_state",
        "Close your own account from Privacy: it asks for your password.",
      );
  }
  const memberId = input.memberId ?? actor.memberId;
  if (!UUID.test(memberId)) throw new DomainError("not_found");
  await noRealSignInHere(db, actor.libraryId);

  await inTransaction(db, async (tx) => {
    const [m] = await tx
      .select()
      .from(member)
      .where(
        and(eq(member.id, memberId), eq(member.libraryId, actor.libraryId)),
      )
      .for("update");
    if (!m) throw new DomainError("not_found");
    if (own && input.proven !== undefined)
      await stillProven(tx, m.id, input.proven);
    // Compared on the row itself: an id can be written more than one way.
    if (!own && m.id === actor.memberId)
      throw new DomainError(
        "invalid_state",
        "Close your own account from Privacy: it asks for your password.",
      );
    if (!own && m.role !== "member" && actor.role !== "admin")
      throw new DomainError(
        "forbidden",
        "Only an admin can close a colleague’s account.",
      );
    if (m.role === "admin") {
      const [admins] = await tx
        .select({ n: count() })
        .from(member)
        .where(
          and(eq(member.libraryId, m.libraryId), eq(member.role, "admin")),
        );
      if ((admins?.n ?? 0) <= 1)
        throw new DomainError(
          "invalid_state",
          "This is the library’s only admin. Make someone else an admin first.",
        );
    }
    const [[out], [owed]] = await Promise.all([
      tx
        .select({ n: count() })
        .from(loan)
        .where(and(eq(loan.memberId, m.id), isNull(loan.returnedAt))),
      tx
        .select({ n: count() })
        .from(fine)
        .where(and(eq(fine.memberId, m.id), eq(fine.status, "open"))),
    ]);
    if ((out?.n ?? 0) > 0)
      throw new DomainError(
        "invalid_state",
        `${out?.n === 1 ? "A book is" : `${out?.n} books are`} still out on this card. Return ${out?.n === 1 ? "it" : "them"} first.`,
      );
    if ((owed?.n ?? 0) > 0)
      throw new DomainError(
        "invalid_state",
        "There are open fines on this card. Settle them at the desk first.",
      );
    // Each open hold is cancelled properly, so a copy waiting on the shelf goes to the next reader.
    const open = await tx
      .select({ id: hold.id })
      .from(hold)
      .where(
        and(
          eq(hold.memberId, m.id),
          inArray(hold.status, ["waiting", "ready"]),
        ),
      );
    for (const h of open) await cancelHold(tx, actor, { holdId: h.id, now });
    await audit(tx, actor, "member.closed", "member", m.id, {
      by: own ? "member" : "staff",
      role: m.role,
    });
    await tx.delete(member).where(eq(member.id, m.id));
    if (m.userId) {
      const [elsewhere] = await tx
        .select({ id: member.id })
        .from(member)
        .where(eq(member.userId, m.userId))
        .limit(1);
      // Takes the password and every session with it.
      if (!elsewhere) await tx.delete(user).where(eq(user.id, m.userId));
    }
  });
  return { closed: true };
}

/**
 * The password, asked once more, before something that could hand the account to someone else.
 * Returns the stored hash it matched, so the change that follows can insist it is still that one.
 */
export async function confirmPassword(
  db: Db,
  passwords: Passwords,
  actor: Actor,
  password: string,
  now = new Date(),
): Promise<string> {
  const m = await myRow(db, actor);
  const hash = m.userId ? await passwordHashOf(db, m.userId) : null;
  if (m.lockedUntil && m.lockedUntil > now) throw locked(m.lockedUntil, now);
  if (!hash || !(await passwords.verify(password, hash))) {
    await countFailure(db, m.id, now);
    throw new DomainError("validation_failed", "Your password is wrong.");
  }
  return hash;
}
