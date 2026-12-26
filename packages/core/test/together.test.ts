import { copy, edition, loan, member, readingLog, work } from "@kosha/db";
import { createTestDiscoveryDb } from "@kosha/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { similarWorks } from "../src/similar";
import {
  borrowedTogether,
  MIN_READERS,
  saveBorrowedTogether,
  togetherWith,
} from "../src/together";
import { seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
let d: Awaited<ReturnType<typeof createTestDiscoveryDb>>;
let libraryId: string;
let people: string[];
beforeAll(async () => {
  t = await seededDb();
  d = await createTestDiscoveryDb();
  libraryId = t.summary.libraryId;
  // Start from no linked loans: only what a test lends counts.
  await t.db.update(loan).set({ memberId: null });
  people = (await t.db.select({ id: member.id }).from(member)).map((m) => m.id);
});
afterAll(async () => {
  await t.close();
  await d.close();
});

/** A returned loan for each of the first `n` members. */
async function lent(workId: string, n: number) {
  const [c] = await t.db
    .select({ id: copy.id })
    .from(copy)
    .innerJoin(edition, eq(edition.id, copy.editionId))
    .where(eq(edition.workId, workId));
  await t.db.insert(loan).values(
    people.slice(0, n).map((memberId) => ({
      libraryId,
      copyId: c?.id as string,
      memberId,
      issuedAt: new Date("2026-12-01T06:00:00Z"),
      dueAt: new Date("2026-12-08T06:00:00Z"),
      returnedAt: new Date("2026-12-05T06:00:00Z"),
    })),
  );
}
const asDiscovery = () => d.db as never;

describe("borrowedTogether", () => {
  it("counts a pair only when enough different people borrowed both", async () => {
    await lent("kosha:godaan", MIN_READERS);
    await lent("kosha:clean-code", MIN_READERS);
    // One person fewer; and the same two borrowing it again changes nothing.
    await lent("kosha:sapiens", MIN_READERS - 1);
    await lent("kosha:sapiens", MIN_READERS - 1);
    expect(await borrowedTogether(t.db, libraryId)).toEqual([
      { workId: "kosha:clean-code", otherWorkId: "kosha:godaan", score: 1 },
      { workId: "kosha:godaan", otherWorkId: "kosha:clean-code", score: 1 },
    ]);
  });

  it("never reads the reading log, or another library's loans", async () => {
    const [e] = await t.db
      .select()
      .from(edition)
      .where(eq(edition.workId, "kosha:the-guide"));
    await t.db.insert(readingLog).values(
      people.slice(0, 5).map((memberId) => ({
        libraryId,
        memberId,
        editionId: e?.id as string,
        workId: "kosha:the-guide",
        borrowedAt: new Date("2026-11-01"),
        returnedAt: new Date("2026-11-05"),
      })),
    );
    const works = (await borrowedTogether(t.db, libraryId)).map(
      (s) => s.workId,
    );
    expect(works).not.toContain("kosha:the-guide");
    expect(
      await borrowedTogether(t.db, "00000000-0000-4000-8000-000000000000"),
    ).toEqual([]);
  });

  it("is saved per library, replaced each time, and names only known works", async () => {
    const scores = await borrowedTogether(t.db, libraryId);
    expect(await saveBorrowedTogether(asDiscovery(), libraryId, scores)).toBe(
      0,
    );
    await d.db.insert(work).values([
      { id: "kosha:godaan", title: "Godaan" },
      { id: "kosha:clean-code", title: "Clean Code" },
    ]);
    const other = "00000000-0000-4000-8000-000000000001";
    await saveBorrowedTogether(asDiscovery(), other, scores);
    expect(await saveBorrowedTogether(asDiscovery(), libraryId, scores)).toBe(
      2,
    );
    expect(
      await togetherWith(asDiscovery(), libraryId, "kosha:godaan"),
    ).toEqual(["kosha:clean-code"]);
    await saveBorrowedTogether(asDiscovery(), libraryId, []);
    expect(
      await togetherWith(asDiscovery(), libraryId, "kosha:godaan"),
    ).toEqual([]);
    expect(await togetherWith(asDiscovery(), other, "kosha:godaan")).toEqual([
      "kosha:clean-code",
    ]);
  });

  it("joins similar books, says why, and stays inside the reader's shelves", async () => {
    const like = (age: "adult" | "child") =>
      similarWorks(t.db, {
        libraryId,
        workId: "kosha:the-wild-robot",
        age,
        together: ["kosha:clean-code", "OL1W"],
        limit: 20,
      });
    const found = (await like("adult")).find(
      (x) => x.edition.workId === "kosha:clean-code",
    );
    expect(found?.why).toMatchObject({ borrowedTogether: true });
    expect(
      (await like("child")).some(
        (x) => x.edition.workId === "kosha:clean-code",
      ),
    ).toBe(false);
  });
});
