import { work } from "@kosha/db";
import { createTestDiscoveryDb } from "@kosha/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { enrichWorks } from "../src/enrich";
import type { Client } from "../src/openlibrary";

let t: Awaited<ReturnType<typeof createTestDiscoveryDb>>;
beforeAll(async () => {
  t = await createTestDiscoveryDb();
  await t.db.insert(work).values(
    ["a", "b", "c"].map((k) => ({
      id: `kosha:${k}`,
      title: `Book ${k}`,
      authors: ["Asha Rao"],
      authorLine: "Asha Rao",
      subjects: ["Ours"],
    })),
  );
});
afterAll(() => t.close());

it("fills sure matches, leaves the rest, and resumes after a failure", async () => {
  let down = true;
  const client: Client = {
    async search({ title }) {
      if (title === "Book b") return [];
      if (title === "Book c" && down) throw new Error("timeout");
      return [
        {
          key: title === "Book a" ? "/works/OL1W" : "/works/OL2W",
          title,
          author_name: ["Asha Rao"],
          cover_i: -1,
          subject: ["Theirs"],
          readinglog_count: 5,
        },
      ];
    },
    description: async () => "X".repeat(50),
  };
  const db = t.db as never;
  expect(await enrichWorks(db, client)).toEqual({
    matched: 1,
    unmatched: ["Book b"],
    failed: ["Book c"],
  });
  down = false;
  expect((await enrichWorks(db, client)).matched).toBe(1);
  const rows = await t.db.select().from(work).orderBy(work.id);
  expect(rows[0]).toMatchObject({
    title: "Book a",
    olWorkId: "OL1W",
    coverId: null,
    subjects: ["Ours", "Theirs"],
    subjectLine: "Ours, Theirs",
    popularity: 5,
  });
  expect(rows[1]).toMatchObject({ olWorkId: null, subjects: ["Ours"] });
});
