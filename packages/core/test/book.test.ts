// The book page's reads: copies and the holds queue, never naming another member (spec §3).
import { copy, edition, hold, member } from "@kosha/db";
import { and, asc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { copiesForWork, holdQueue } from "../src/book";
import { loadLibrary } from "../src/context";
import { workIdFor } from "../src/demo/seed";
import { waitForEdition } from "../src/holds";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
let memberIds: string[];
beforeAll(async () => {
  t = await seededDb();
  memberIds = (await t.db.select({ id: member.id }).from(member)).map(
    (m) => m.id,
  );
});

const leaksMember = (value: unknown) => {
  const s = JSON.stringify(value);
  return memberIds.some((id) => s.includes(id));
};

describe("copiesForWork", () => {
  it("lists circulating copies with shelf, status and the due date of an active loan", async () => {
    const lines = await copiesForWork(
      t.db,
      t.aisha.libraryId,
      workIdFor("godaan"),
      demoNow(),
    );
    expect(lines.length).toBeGreaterThan(0);
    const onLoan = lines.find((l) => l.status === "on_loan");
    expect(onLoan?.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(lines.map((l) => l.accessionNo)).toEqual(
      [...lines.map((l) => l.accessionNo)].sort(),
    );
  });

  it("never names who has a copy", async () => {
    const lines = await copiesForWork(
      t.db,
      t.aisha.libraryId,
      workIdFor("atomic-habits"),
      demoNow(),
    );
    expect(leaksMember(lines)).toBe(false);
  });

  it("is empty for a work the library doesn't hold", async () => {
    expect(
      await copiesForWork(
        t.db,
        t.aisha.libraryId,
        "kosha:no-such-book",
        demoNow(),
      ),
    ).toEqual([]);
  });
});

describe("holdQueue", () => {
  it("lists positions in order with waits from waitForEdition", async () => {
    const q = await holdQueue(
      t.db,
      t.aisha.libraryId,
      null,
      workIdFor("atomic-habits"),
      demoNow(),
    );
    expect(q.total).toBe(14);
    expect(q.positions).toHaveLength(5);
    expect(q.positions.map((p) => p.position)).toEqual([1, 2, 3, 4, 5]);
    const lib = await loadLibrary(t.db, t.aisha.libraryId);
    const ed = (await t.editionRow("atomic-habits"))?.id as string;
    const w3 = await waitForEdition(t.db, lib, ed, 3, demoNow());
    expect(q.positions[2]).toMatchObject({
      lowDays: w3?.lowDays,
      highDays: w3?.highDays,
      isDemo: true,
    });
    expect(q.positions.every((p) => !p.you)).toBe(true);
  });

  it("marks only the asker's own position, and includes it past max", async () => {
    const ed = (await t.editionRow("atomic-habits"))?.id as string;
    const waiting = await t.db
      .select({ memberId: hold.memberId })
      .from(hold)
      .where(and(eq(hold.editionId, ed), eq(hold.status, "waiting")))
      .orderBy(asc(hold.createdAt), asc(hold.id));
    const second = waiting[1];
    expect(second).toBeDefined();
    const asker = await t.actorFor(second?.memberId as string);

    const all = await holdQueue(
      t.db,
      t.aisha.libraryId,
      asker,
      workIdFor("atomic-habits"),
      demoNow(),
      50,
    );
    expect(all.positions.filter((p) => p.you).map((p) => p.position)).toEqual([
      2,
    ]);

    const short = await holdQueue(
      t.db,
      t.aisha.libraryId,
      asker,
      workIdFor("atomic-habits"),
      demoNow(),
      1,
    );
    expect(short.positions.map((p) => p.position)).toEqual([1, 2]);
    expect(short.positions.filter((p) => p.you).map((p) => p.position)).toEqual(
      [2],
    );
  });

  it("never returns a member id", async () => {
    const q = await holdQueue(
      t.db,
      t.aisha.libraryId,
      t.aisha,
      workIdFor("klara-and-the-sun"),
      demoNow(),
      50,
    );
    expect(leaksMember(q)).toBe(false);
  });

  it("is empty when nobody waits", async () => {
    const q = await holdQueue(
      t.db,
      t.aisha.libraryId,
      t.aisha,
      workIdFor("clean-code"),
      demoNow(),
    );
    expect(q).toMatchObject({ total: 0, positions: [] });
  });
});

describe("holdQueue with two editions", () => {
  it("is one edition's queue: places match what POST /holds and listHolds count", async () => {
    const workId = workIdFor("klara-and-the-sun");
    const first = await t.editionRow("klara-and-the-sun");
    const [second] = await t.db
      .insert(edition)
      .values({
        libraryId: t.aisha.libraryId,
        workId,
        title: "Klara and the Sun",
      })
      .returning();
    await t.db.insert(copy).values({
      libraryId: t.aisha.libraryId,
      editionId: second?.id as string,
      accessionNo: "TEST-2ED-1",
      barcode: "TEST-2ED-1",
      shelf: "K-3",
      status: "on_loan",
    });
    const others = memberIds.filter((id) => id !== t.aisha.memberId);
    // Someone holds the second edition before anyone else.
    await t.db.insert(hold).values({
      libraryId: t.aisha.libraryId,
      memberId: others[0] as string,
      editionId: second?.id as string,
      createdAt: demoNow(-30),
    });
    const firstWaiting = await t.db
      .select({ memberId: hold.memberId })
      .from(hold)
      .where(
        and(
          eq(hold.editionId, first?.id as string),
          eq(hold.status, "waiting"),
        ),
      )
      .orderBy(asc(hold.createdAt), asc(hold.id));
    const asker = await t.actorFor(firstWaiting[0]?.memberId as string);

    const q = await holdQueue(
      t.db,
      t.aisha.libraryId,
      asker,
      workId,
      demoNow(),
      50,
    );
    expect(q.editionId).toBe(first?.id);
    expect(q.total).toBe(firstWaiting.length);
    expect(q.positions.find((p) => p.you)?.position).toBe(1);

    const theirs = await holdQueue(
      t.db,
      t.aisha.libraryId,
      null,
      workId,
      demoNow(),
      50,
      second?.id as string,
    );
    expect(theirs).toMatchObject({ editionId: second?.id, total: 1 });
  });
});
