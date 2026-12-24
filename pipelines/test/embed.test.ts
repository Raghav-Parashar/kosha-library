import { work, workEmbedding } from "@kosha/db";
import { createTestDiscoveryDb } from "@kosha/db/testing";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { embedWorks } from "../src/embed-works";

it("embeds only what is missing or changed", async () => {
  const t = await createTestDiscoveryDb();
  try {
    const db = t.db as never;
    await t.db.insert(work).values(
      Array.from({ length: 40 }, (_, i) => ({
        id: `kosha:b${i}`,
        title: `Book ${i}`,
      })),
    );
    const sizes: number[] = [];
    const embed = async (texts: string[]) => {
      sizes.push(texts.length);
      return texts.map(() => Array.from({ length: 384 }, () => 0.5));
    };
    expect(await embedWorks(db, embed)).toBe(40);
    expect(sizes).toEqual([32, 8]);
    expect(await embedWorks(db, embed)).toBe(0);
    await t.db
      .update(work)
      .set({ updatedAt: sql`now() + interval '1 minute'` })
      .where(eq(work.id, "kosha:b3"));
    expect(await embedWorks(db, embed)).toBe(1);
    expect(await t.db.$count(workEmbedding)).toBe(40);
  } finally {
    await t.close();
  }
});
