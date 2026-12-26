import { searchLog } from "@kosha/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchCatalog } from "../src/catalog";
import { fuseRanks, similarWorks } from "../src/similar";
import { seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(() => t.close());

describe("fuseRanks", () => {
  it("puts what both lists agree on first, and counts repeats once", () => {
    expect(
      fuseRanks([
        ["a", "b", "c"],
        ["c", "d", "d"],
      ])[0],
    ).toBe("c");
    expect(fuseRanks([["a", "b"], []])).toEqual(["a", "b"]);
  });
});

describe("similarWorks", () => {
  it("finds held books sharing an author or subjects, never the book itself", async () => {
    const r = await similarWorks(t.db, {
      libraryId: t.summary.libraryId,
      age: "adult",
      workId: "kosha:the-wild-robot",
    });
    expect(r[0]?.edition.workId).toBe("kosha:wild-robot-escapes");
    expect(r[0]?.why.sameAuthor).toBe(true);
    expect(r.map((x) => x.edition.workId)).not.toContain(
      "kosha:the-wild-robot",
    );
    expect(
      r.every((x) => x.why.sameAuthor || x.why.sharedSubjects.length > 0),
    ).toBe(true);
  });
  it("adds neighbours in meaning, but only books this library holds", async () => {
    const r = await similarWorks(t.db, {
      libraryId: t.summary.libraryId,
      age: "adult",
      workId: "kosha:the-wild-robot",
      near: ["OL999W", "kosha:godaan"],
    });
    const godaan = r.find((x) => x.edition.workId === "kosha:godaan");
    expect(godaan?.why).toEqual({
      sameAuthor: false,
      sharedSubjects: [],
      borrowedTogether: false,
    });
    expect(r.some((x) => x.edition.workId === "OL999W")).toBe(false);
  });
  it("is empty for a book not held", async () => {
    expect(
      await similarWorks(t.db, {
        libraryId: t.summary.libraryId,
        age: "adult",
        workId: "kosha:nope",
      }),
    ).toEqual([]);
  });
});

describe("search by meaning", () => {
  const search = (q: string, semantic: (q: string) => Promise<string[]>) =>
    searchCatalog(t.db, {
      libraryId: t.summary.libraryId,
      age: "adult",
      q,
      semantic,
    });

  it("adds close books when the words match nothing, and still logs a miss", async () => {
    const r = await search("zzqx vvkw", async () => [
      "kosha:the-wild-robot",
      "OL1W",
    ]);
    expect(r.items.map((i) => i.workId)).toEqual(["kosha:the-wild-robot"]);
    expect(r).toMatchObject({ total: 1, nextCursor: null });
    const mine = (await t.db.select().from(searchLog)).find(
      (l) => l.query === "zzqx vvkw",
    );
    expect(mine?.resultCount).toBe(0);
  });
  it("keeps word matches first and never repeats a book", async () => {
    const r = await search("wild robot", async () => [
      "kosha:the-wild-robot",
      "kosha:godaan",
    ]);
    const ids = r.items.map((i) => i.workId);
    expect(ids.at(-1)).toBe("kosha:godaan");
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("doesn't ask when the words already match plenty", async () => {
    let asked = 0;
    await search("introduction to", async () => {
      asked++;
      return [];
    });
    const many = await searchCatalog(t.db, {
      libraryId: t.summary.libraryId,
      age: "adult",
      q: "introduction to",
    });
    expect(asked).toBe(many.total < 8 ? 1 : 0);
  });
});
