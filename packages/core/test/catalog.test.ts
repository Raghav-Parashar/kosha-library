import { searchLog } from "@kosha/db";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getWork,
  listCopies,
  listEditions,
  normaliseQuery,
  searchCatalog,
} from "../src/catalog";
import { workIdFor } from "../src/demo/seed";
import { buyNext, kpis, notFoundSearches } from "../src/reports";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close();
});
const lib = () => t.summary.libraryId;
const titles = async (q: string) =>
  (
    await searchCatalog(t.db, { libraryId: lib(), age: "adult", q, log: false })
  ).items.map((h) => h.title);

describe("search", () => {
  it.each([
    ["godaan", "Godaan"],
    ["गोदान", "Godaan"],
    ["klara", "Klara and the Sun"],
    ["atomic habits", "Atomic Habits"],
    ["karumanchi", "Data Structures and Algorithms Made Easy"],
    ["malgudy days", "Malgudi Days"], // typo, caught by trigrams
    ["Psychology of money", "The Psychology of Money"],
    ["algorithms", "Introduction to Algorithms"],
  ])("%s finds %s", async (q, title) => {
    expect(await titles(q)).toContain(title);
  });

  it("finds books by subject and language when titles match little", async () => {
    // Its subjects say Python programming; its title only says Python.
    expect((await titles("python programming"))[0]).toBe("Python Crash Course");
    expect(await titles("hindi")).toEqual(
      expect.arrayContaining(["Godaan", "Nirmala"]),
    );
    const all = await titles("python programming");
    expect(new Set(all).size).toBe(all.length);
  });

  it("logs a subject match as found, and keeps to the page asked for", async () => {
    const q = "python programming beginners";
    const r = await searchCatalog(t.db, {
      libraryId: lib(),
      age: "adult",
      q,
      limit: 1,
    });
    expect(r.items).toHaveLength(1);
    const [row] = await t.db
      .select()
      .from(searchLog)
      .where(eq(searchLog.query, q));
    expect(row?.resultCount).toBeGreaterThan(0);
  });

  it("never shows a young reader an unmarked book by its subject", async () => {
    const r = await searchCatalog(t.db, {
      libraryId: lib(),
      age: "child",
      q: "python programming",
    });
    expect(r.items.map((i) => i.title)).not.toContain("Python Crash Course");
  });

  it("ranks the exact title first", async () => {
    expect((await titles("the guide"))[0]).toBe("The Guide");
  });

  it("finds an author's books", async () => {
    const narayan = await titles("narayan");
    expect(narayan).toEqual(
      expect.arrayContaining([
        "Malgudi Days",
        "Swami and Friends",
        "The Guide",
      ]),
    );
  });

  it("treats input as text, never as syntax", async () => {
    for (const q of [
      "'; drop table edition; --",
      "a | b & !c",
      "(((",
      "%_%",
      "\\",
    ]) {
      await expect(
        searchCatalog(t.db, { libraryId: lib(), age: "adult", q, log: false }),
      ).resolves.toBeDefined();
    }
  });

  it("reports availability with each hit", async () => {
    const [hit] = (
      await searchCatalog(t.db, {
        libraryId: lib(),
        age: "adult",
        q: "atomic habits",
        log: false,
      })
    ).items;
    expect(hit?.availability).toMatchObject({
      copies: 2,
      available: 0,
      onLoan: 2,
      holdsWaiting: 14,
    });
  });

  it("pages with an opaque cursor", async () => {
    const first = await searchCatalog(t.db, {
      libraryId: lib(),
      age: "adult",
      q: "engineering",
      limit: 3,
      log: false,
    });
    expect(first.items).toHaveLength(3);
    expect(first.nextCursor).toBeTruthy();
    const second = await searchCatalog(t.db, {
      libraryId: lib(),
      age: "adult",
      q: "engineering",
      limit: 3,
      cursor: first.nextCursor as string,
      log: false,
    });
    expect(second.items.map((h) => h.id)).not.toEqual(
      expect.arrayContaining(first.items.map((h) => h.id)),
    );
  });

  it("logs anonymised queries, including ones that found nothing", async () => {
    await searchCatalog(t.db, {
      libraryId: lib(),
      age: "adult",
      q: "  The  Silent   PATIENT ",
      now: demoNow(),
    });
    const rows = await t.db
      .select()
      .from(searchLog)
      .where(
        and(
          eq(searchLog.libraryId, lib()),
          eq(searchLog.query, "the silent patient"),
          eq(searchLog.day, "2026-12-09"),
        ),
      );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.resultCount).toBe(0);
    expect(Object.keys(rows[0] ?? {})).toEqual([
      "id",
      "libraryId",
      "query",
      "resultCount",
      "day",
    ]);
  });

  it("normalises queries", () => {
    expect(normaliseQuery("  R.K.   Narayan ")).toBe("r.k. narayan");
    expect(normaliseQuery("x".repeat(500))).toHaveLength(200);
  });

  it("rejects empty queries", async () => {
    await expect(
      searchCatalog(t.db, { libraryId: lib(), age: "adult", q: "   " }),
    ).rejects.toMatchObject({ code: "validation_failed" });
  });
});

describe("works, editions and copies", () => {
  it("shows a work with an estimated wait when nothing is on the shelf", async () => {
    const w = await getWork(t.db, {
      libraryId: lib(),
      age: "adult",
      workId: workIdFor("atomic-habits"),
      now: demoNow(),
    });
    expect(w.availability).toMatchObject({
      copies: 2,
      available: 0,
      holdsWaiting: 14,
    });
    expect(w.waitForNewHold).toMatchObject({
      kind: "estimate",
      isDemo: true,
      position: 15,
      copies: 2,
    });
  });

  it("has no wait when a copy is available", async () => {
    const w = await getWork(t.db, {
      libraryId: lib(),
      age: "adult",
      workId: workIdFor("the-hobbit"),
      now: demoNow(),
    });
    expect(w.waitForNewHold).toBeNull();
  });

  it("does not find unknown works", async () => {
    await expect(
      getWork(t.db, { libraryId: lib(), age: "adult", workId: "kosha:nope" }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("pages every edition exactly once", async () => {
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await listEditions(t.db, {
        libraryId: lib(),
        age: "adult",
        limit: 40,
        cursor,
      });
      for (const e of page.items) seen.add(e.id);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen.size).toBe(t.summary.editions);
  });

  it("lists copies of an edition with call-number shelves", async () => {
    const page = await listCopies(t.db, {
      libraryId: lib(),
      age: "adult",
      editionId: t.editionId("clrs"),
    });
    expect(page.items).toHaveLength(5);
    expect(page.items.every((c) => /^[A-Z]-\d+$/.test(c.shelf))).toBe(true);
    const e = await listEditions(t.db, {
      libraryId: lib(),
      age: "adult",
      workId: workIdFor("clrs"),
    });
    expect(e.items[0]?.callNumber).toBe("005.1 COR");
  });
});

describe("reports", () => {
  it("summarises the day for staff, labelled demo", async () => {
    const k = await kpis(t.db, t.ravi, demoNow());
    expect(k.isDemo).toBe(true);
    expect(k.activeLoans).toBeGreaterThan(20);
    expect(k.holdsWaiting).toBeGreaterThanOrEqual(21);
    expect(k.holdsReady).toBeGreaterThanOrEqual(3);
    expect(k.copies).toBe(t.summary.copies);
  });

  it("puts Atomic Habits at the top of buy-next", async () => {
    const [top] = await buyNext(t.db, t.ravi);
    expect(top).toMatchObject({
      title: "Atomic Habits",
      holds: 14,
      copies: 2,
      holdsPerCopy: 7,
      suggestedCopies: 3,
    });
  });

  it("lists searches that found nothing", async () => {
    const rows = await notFoundSearches(t.db, t.ravi, { now: demoNow() });
    expect(rows[0]).toMatchObject({ query: "ikigai", searches: 6 });
    expect(rows.map((r) => r.query)).toContain("gate cse previous year papers");
  });
});
