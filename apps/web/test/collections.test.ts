import { demoWorks, seedDemoCollections } from "@kosha/core/demo";
import { type DiscoveryDb, work } from "@kosha/db";
import { createTestDiscoveryDb } from "@kosha/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCollections } from "@/server/collections";
import { apiHarness } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
let d: Awaited<ReturnType<typeof createTestDiscoveryDb>>;
beforeAll(async () => {
  h = await apiHarness();
  d = await createTestDiscoveryDb();
  await d.db.insert(work).values(demoWorks());
  await seedDemoCollections(d.db as unknown as DiscoveryDb, h.libraryId);
});
afterAll(async () => {
  await h.close();
  await d.close?.();
});

describe("loadCollections", () => {
  it("reads display tables from discovery with each book's note and true availability", async () => {
    const c = await loadCollections(
      h.db,
      d.db as unknown as DiscoveryDb,
      h.libraryId,
      "adult",
    );
    expect(c.available).toBe(true);
    expect(c.collections.map((x) => x.title)).toEqual([
      "Monsoon reading",
      "Short reads for a long week",
    ]);
    const monsoon = c.collections[0];
    expect(monsoon?.books[0]).toMatchObject({
      title: "Malgudi Days",
      note: "Short stories for a rainy week",
    });
    expect(monsoon?.books.every((b) => b.availability.copies > 0)).toBe(true);
  });

  it("says plainly when there is no discovery database", async () => {
    expect(await loadCollections(h.db, null, h.libraryId, "adult")).toEqual({
      available: false,
      collections: [],
    });
  });
});
