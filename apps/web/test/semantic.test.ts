import { type DiscoveryDb, work, workEmbedding } from "@kosha/db";
import { createTestDiscoveryDb } from "@kosha/db/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { nearestWorks, semanticSearch } from "@/server/semantic";

const axis = (...at: [number, number][]) => {
  const v = Array.from({ length: 384 }, () => 0);
  for (const [i, x] of at) v[i] = x;
  return v;
};

let t: Awaited<ReturnType<typeof createTestDiscoveryDb>>;
let db: DiscoveryDb;
beforeAll(async () => {
  t = await createTestDiscoveryDb();
  db = t.db as unknown as DiscoveryDb;
  const vectors = {
    robot: axis([0, 1]),
    android: axis([0, 0.9], [1, 0.3]),
    village: axis([5, 1]),
  };
  for (const [k, embedding] of Object.entries(vectors)) {
    await db.insert(work).values({ id: `kosha:${k}`, title: k });
    await db
      .insert(workEmbedding)
      .values({ workId: `kosha:${k}`, embedding, model: "test" });
  }
});
afterAll(() => t.close());

describe("meaning lookups", () => {
  it("gives close works, closest first, and asks once per query", async () => {
    const embed = vi.fn(async () => [axis([0, 1])]);
    const find = semanticSearch(db, embed);
    expect(await find?.("machines that feel")).toEqual([
      "kosha:robot",
      "kosha:android",
    ]);
    await find?.("machines that feel");
    expect(embed).toHaveBeenCalledTimes(1);
    expect(await find?.("abc")).toEqual([]);
  });
  it("finds nothing, quietly, when the embedder fails or is missing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const find = semanticSearch(db, async () => {
      throw new Error("secret query text");
    });
    expect(await find?.("robots")).toEqual([]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
    warn.mockRestore();
    expect(semanticSearch(db, undefined)).toBeUndefined();
  });
  it("gives a work's neighbours without itself", async () => {
    expect(await nearestWorks(db, "kosha:robot")).toEqual(["kosha:android"]);
    expect(await nearestWorks(db, "kosha:none")).toEqual([]);
    expect(await nearestWorks(null, "kosha:robot")).toEqual([]);
  });
});
