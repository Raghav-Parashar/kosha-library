import { library, policy } from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetDemo } from "../src/demo/seed";
import { createLibrary, listLibraries } from "../src/libraries";
import { seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(() => t.close());

describe("createLibrary", () => {
  it("adds an empty library with loan rules, and refuses the same slug twice", async () => {
    const north = await createLibrary(t.db, { slug: "north", name: " North " });
    expect(north).toMatchObject({
      name: "North",
      timezone: "Asia/Kolkata",
      isDemo: false,
    });
    const rules = await t.db
      .select()
      .from(policy)
      .where(eq(policy.libraryId, north.id));
    expect(rules.map((p) => p.memberType).sort()).toEqual([
      "faculty",
      "staff",
      "student",
    ]);
    await expect(
      createLibrary(t.db, { slug: "north", name: "Again" }),
    ).rejects.toThrow(/already/);
    expect((await listLibraries(t.db)).map((l) => l.slug)).toEqual([
      "central",
      "north",
    ]);
  });

  it("refuses a bad slug, name or time zone", async () => {
    for (const bad of [
      { slug: "North Campus", name: "N" },
      { slug: "x", name: "  " },
      { slug: "x", name: "X", timezone: "Mars/Olympus" },
    ])
      await expect(createLibrary(t.db, bad)).rejects.toMatchObject({
        code: "validation_failed",
      });
  });

  it("is untouched by the nightly demo reset", async () => {
    const before = await t.db
      .select()
      .from(library)
      .where(eq(library.slug, "north"));
    await resetDemo(t.db);
    expect(
      await t.db.select().from(library).where(eq(library.slug, "north")),
    ).toEqual(before);
  });
});
