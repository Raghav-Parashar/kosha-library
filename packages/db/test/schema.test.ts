import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copy, edition, library, loan, member, rowsOf } from "../src";
import { work, workEmbedding } from "../src/discovery";
import { createTestCirculationDb, createTestDiscoveryDb } from "../src/testing";

describe("circulation schema", () => {
  let t: Awaited<ReturnType<typeof createTestCirculationDb>>;
  beforeAll(async () => {
    t = await createTestCirculationDb();
  });
  afterAll(async () => {
    await t.close();
  });

  it("refuses a second active loan for the same copy", async () => {
    const [lib] = await t.db
      .insert(library)
      .values({ slug: "t", name: "Test" })
      .returning();
    if (!lib) throw new Error("no library");
    const [m] = await t.db
      .insert(member)
      .values({ libraryId: lib.id, displayName: "M", cardNumber: "1" })
      .returning();
    const [e] = await t.db
      .insert(edition)
      .values({
        libraryId: lib.id,
        workId: "kosha:t",
        title: "Godaan",
        authorLine: "Premchand",
      })
      .returning();
    if (!m || !e) throw new Error("seed failed");
    const [c] = await t.db
      .insert(copy)
      .values({
        libraryId: lib.id,
        editionId: e.id,
        accessionNo: "1",
        barcode: "B1",
        shelf: "F-1",
      })
      .returning();
    if (!c) throw new Error("no copy");
    const row = {
      libraryId: lib.id,
      copyId: c.id,
      memberId: m.id,
      issuedAt: new Date(),
      dueAt: new Date(),
    };
    await t.db.insert(loan).values(row);
    await expect(t.db.insert(loan).values(row)).rejects.toThrow();
    // A returned loan frees the copy for the next one.
    await t.db.update(loan).set({ returnedAt: new Date() });
    await expect(t.db.insert(loan).values(row)).resolves.toBeDefined();
  });

  it("builds the full-text and trigram indexes", async () => {
    const rows = rowsOf<{ title: string }>(
      await t.db.execute(
        sql`select title from edition where search @@ websearch_to_tsquery('english', 'godaan') or title % 'Godan'`,
      ),
    );
    expect(rows.map((r) => r.title)).toContain("Godaan");
  });
});

describe("discovery schema", () => {
  it("stores halfvec(384) embeddings behind pgvector", async () => {
    const t = await createTestDiscoveryDb();
    try {
      await t.db.insert(work).values({ id: "kosha:test", title: "Test" });
      const embedding = Array.from({ length: 384 }, (_, i) => (i % 7) / 7);
      await t.db
        .insert(workEmbedding)
        .values({ workId: "kosha:test", embedding, model: "test" });
      const rows = rowsOf<{ d: number }>(
        await t.db.execute(
          sql`select embedding <=> ${JSON.stringify(embedding)}::halfvec as d from work_embedding`,
        ),
      );
      expect(Number(rows[0]?.d)).toBeCloseTo(0, 3);
    } finally {
      await t.close();
    }
  });
});
