import { hold, loan, member, notification, user } from "@kosha/db";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  deliverNotifications,
  type Message,
  queueOverdueNotices,
  runDaily,
} from "../src/daily";
import { demoNow, seededDb } from "./helpers";

describe("the daily job", () => {
  let t: Awaited<ReturnType<typeof seededDb>>;
  let libraryId: string;
  beforeAll(async () => {
    t = await seededDb();
    libraryId = t.summary.libraryId;
  });
  beforeEach(async () => {
    await t.reset();
    await t.db.delete(notification);
  });
  afterAll(() => t.close());

  /** Gives an ordinary member a sign-in with an address. */
  async function reachable(memberId: string, verified = true) {
    const id = `u-${memberId}`;
    await t.db
      .insert(user)
      .values({
        id,
        name: "Reader",
        email: `${memberId}@example.test`,
        emailVerified: verified,
      })
      .onConflictDoUpdate({
        target: user.id,
        set: { emailVerified: verified },
      });
    await t.db
      .update(member)
      .set({ userId: id })
      .where(eq(member.id, memberId));
  }
  async function overdueReader(now: Date) {
    const rows = await t.db
      .select()
      .from(loan)
      .innerJoin(member, eq(member.id, loan.memberId))
      .where(and(isNull(loan.returnedAt), isNull(member.demoPersona)));
    const l = rows.find((r) => r.loan.dueAt < now)?.loan;
    if (!l?.memberId) throw new Error("no overdue loan in the seed");
    return { loanId: l.id, memberId: l.memberId };
  }

  it("expires ready holds, unlinks old loans, and changes nothing the second time", async () => {
    const now = demoNow(40);
    const first = await runDaily(t.db, { libraryId, now });
    expect(first.holdsExpired).toBeGreaterThan(0);
    expect(first.loansUnlinked).toBeGreaterThan(0);
    expect(first.overdueQueued).toBeGreaterThan(0);
    expect(await runDaily(t.db, { libraryId, now })).toEqual({
      holdsExpired: 0,
      overdueQueued: 0,
      loansUnlinked: 0,
    });
  });

  it("queues one overdue notice per loan and due date", async () => {
    const now = demoNow();
    const n = await queueOverdueNotices(t.db, { libraryId, now });
    const { loanId } = await overdueReader(now);
    expect(await queueOverdueNotices(t.db, { libraryId, now })).toBe(0);
    // Renewed, then late again: a new notice.
    await t.db
      .update(loan)
      .set({ dueAt: demoNow(2) })
      .where(eq(loan.id, loanId));
    expect(
      await queueOverdueNotices(t.db, { libraryId, now: demoNow(2, 11) }),
    ).toBeGreaterThan(0);
    expect(n).toBeGreaterThan(0);
  });

  it("sends to verified readers only, once, and never to demo personas", async () => {
    const now = demoNow();
    const { memberId } = await overdueReader(now);
    await reachable(memberId);
    await queueOverdueNotices(t.db, { libraryId, now });
    await t.db.insert(notification).values({
      libraryId,
      memberId: t.aisha.memberId,
      kind: "hold_ready",
      payload: {},
    });
    const sent: Message[] = [];
    const send = async (m: Message) => void sent.push(m);
    const r = await deliverNotifications(t.db, { libraryId, now, send });
    expect(r.failed).toBe(0);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((m) => m.to === `${memberId}@example.test`)).toBe(true);
    expect(sent[0]?.subject).toMatch(/^Overdue: /);
    const [aisha] = await t.db
      .select()
      .from(notification)
      .where(eq(notification.memberId, t.aisha.memberId));
    expect(aisha).toMatchObject({ skippedReason: "demo", sentAt: null });
    expect(await deliverNotifications(t.db, { libraryId, now, send })).toEqual({
      sent: 0,
      skipped: 0,
      failed: 0,
    });
  });

  it("skips an unverified address and keeps a failed send for next time", async () => {
    const now = demoNow();
    const { memberId } = await overdueReader(now);
    await reachable(memberId, false);
    await queueOverdueNotices(t.db, { libraryId, now });
    const never = async () => {
      throw new Error("must not send");
    };
    expect(
      (await deliverNotifications(t.db, { libraryId, now, send: never }))
        .failed,
    ).toBe(0);
    await t.db.delete(notification);
    await reachable(memberId);
    await queueOverdueNotices(t.db, { libraryId, now });
    const a = await deliverNotifications(t.db, { libraryId, now, send: never });
    expect(a.failed).toBeGreaterThan(0);
    const b = await deliverNotifications(t.db, {
      libraryId,
      now,
      send: async () => {},
    });
    expect(b.sent).toBe(a.failed);
  });

  it("drops a hold notice once the hold is no longer ready", async () => {
    const now = demoNow();
    const { memberId } = await overdueReader(now);
    await reachable(memberId);
    const [ready] = await t.db
      .select()
      .from(hold)
      .where(eq(hold.status, "ready"));
    if (!ready) throw new Error("no ready hold in the seed");
    await t.db.update(hold).set({ memberId }).where(eq(hold.id, ready.id));
    const queue = () =>
      t.db.insert(notification).values({
        libraryId,
        memberId,
        kind: "hold_ready",
        payload: { holdId: ready.id },
      });
    const sent: Message[] = [];
    const send = async (m: Message) => void sent.push(m);
    await queue();
    await deliverNotifications(t.db, { libraryId, now, send });
    expect(sent[0]?.text).toMatch(/shelf H-2/);
    await queue();
    await t.db
      .update(hold)
      .set({ status: "cancelled" })
      .where(eq(hold.id, ready.id));
    expect(await deliverNotifications(t.db, { libraryId, now, send })).toEqual({
      sent: 0,
      skipped: 1,
      failed: 0,
    });
  });
});
