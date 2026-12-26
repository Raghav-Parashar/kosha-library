// A child's account through every surface that shows books, over the real API and loaders.
import { type Actor, listDrafts } from "@kosha/core";
import { demoWorks, seedDemoCollections, workIdFor } from "@kosha/core/demo";
import { type DiscoveryDb, edition, member, work } from "@kosha/db";
import { createTestDiscoveryDb } from "@kosha/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadBook } from "@/server/book";
import { loadCollections } from "@/server/collections";
import { librarianToolsFor } from "@/server/librarian-tools";
import { loadStacks } from "@/server/stacks";
import { apiHarness, demoNow } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
let d: Awaited<ReturnType<typeof createTestDiscoveryDb>>;
let discovery: DiscoveryDb;
let child: Actor;
let cookie: string;
let staff: string;
let marked: Set<string>;
const hidden = workIdFor("sacred-games");
beforeAll(async () => {
  h = await apiHarness({ demoWritesPerDay: 500 });
  d = await createTestDiscoveryDb();
  discovery = d.db as unknown as DiscoveryDb;
  await d.db.insert(work).values(demoWorks());
  await seedDemoCollections(discovery, h.libraryId);
  ({ cookie: staff } = await h.signIn("ravi"));
  const aisha = await h.actorFor("aisha");
  const r = await h.call("PUT", `/desk/members/${aisha.memberId}/age-band`, {
    cookie: staff,
    body: { ageBand: "child" },
  });
  expect(r.status).toBe(200);
  child = await h.actorFor("aisha");
  ({ cookie } = await h.signIn("aisha"));
  marked = new Set(
    (
      await h.db
        .select({ workId: edition.workId })
        .from(edition)
        .where(eq(edition.ageBand, "child"))
    ).map((e) => e.workId),
  );
});
afterAll(async () => {
  await h.close();
  await d.close?.();
});

describe("a child's account", () => {
  it("finds, opens and lists only marked books over the API", async () => {
    const get = (path: string, as?: string) =>
      h.call("GET", path, as ? { cookie: as } : {});
    expect((await get("/search?q=sacred+games")).json.items[0].workId).toBe(
      hidden,
    );
    const s = await get("/search?q=sacred+games", cookie);
    expect(
      s.json.items.every((i: { workId: string }) => marked.has(i.workId)),
    ).toBe(true);
    const path = `/works/${encodeURIComponent(hidden)}`;
    expect((await get(path)).status).toBe(200);
    expect((await get(path, staff)).status).toBe(200);
    expect((await get(path, cookie)).status).toBe(404);
    const all = await get("/editions?limit=100", cookie);
    expect(all.json.items).toHaveLength(marked.size);
    // A query parameter can't widen the shelves: who is asking comes from the session.
    const trick = await get(
      `/editions?workId=${encodeURIComponent(hidden)}&age=adult&ageBand=adult`,
      cookie,
    );
    expect(trick.json.items).toEqual([]);
    const id = (await get(path)).json.editions[0].id;
    expect((await get(`/editions/${id}`, cookie)).status).toBe(404);
    expect((await get(`/copies?editionId=${id}`, cookie)).json.items).toEqual(
      [],
    );
    const hold = await h.call("POST", "/holds", {
      cookie,
      body: { editionId: id },
    });
    expect(hold.status).toBe(404);
  });

  it("the book page, the stacks and the display tables agree", async () => {
    const open = (workId: string) =>
      loadBook(h.db, h.libraryId, child, workId, demoNow(), null);
    expect(await open(hidden)).toBeNull();
    expect((await open(workIdFor("matilda")))?.staff).toBeNull();
    const stacks = await loadStacks(h.db, h.libraryId, "child");
    expect(stacks.length).toBeGreaterThan(0);
    expect(stacks.every((b) => marked.has(b.workId))).toBe(true);
    const tables = await loadCollections(h.db, discovery, h.libraryId, "child");
    expect(
      tables.collections.every(
        (c) => c.books.length > 0 && c.books.every((b) => marked.has(b.workId)),
      ),
    ).toBe(true);
  });

  it("the librarian's tools can't reach a hidden book, but still list their own loans", async () => {
    const tools = librarianToolsFor(h.db, child, demoNow(), null);
    const found = await tools.searchCatalog("sacred games", 8);
    expect(found.every((b) => marked.has(b.workId))).toBe(true);
    expect(await tools.getWork(hidden)).toBeNull();
    expect(await tools.similarWorks(hidden, 5)).toEqual([]);
    await expect(tools.proposeHold(hidden)).rejects.toThrow();
    // Godaan and Clean Code are unmarked and already lent to this reader.
    expect(await tools.myLoans()).toHaveLength(2);
  });
});

describe("staff mark books", () => {
  it("shows the mark on the book page and saves a new one", async () => {
    const ravi = await h.actorFor("ravi");
    const band = async (slug: string) =>
      (
        await loadBook(
          h.db,
          h.libraryId,
          ravi,
          workIdFor(slug),
          demoNow(),
          null,
        )
      )?.staff;
    expect(await band("matilda")).toEqual({ ageBand: "child" });
    expect(await band("sacred-games")).toEqual({ ageBand: null });
    const r = await h.call(
      "PUT",
      `/works/${encodeURIComponent(hidden)}/age-band`,
      { cookie: staff, body: { ageBand: "adult" } },
    );
    expect(r.json).toEqual({ workId: hidden, ageBand: "adult" });
    expect(await band("sacred-games")).toEqual({ ageBand: "adult" });
  });

  it("refuses members, visitors and unknown bands", async () => {
    const path = `/works/${encodeURIComponent(hidden)}/age-band`;
    const put = (as: string | undefined, ageBand: string, to = path) =>
      h.call("PUT", to, { ...(as && { cookie: as }), body: { ageBand } });
    expect((await put(cookie, "child")).status).toBe(403);
    expect((await put(undefined, "child")).status).toBe(401);
    expect((await put(staff, "baby")).status).toBe(422);
    expect(
      (await put(cookie, "adult", `/desk/members/${child.memberId}/age-band`))
        .status,
    ).toBe(403);
    const [m] = await h.db
      .select()
      .from(member)
      .where(eq(member.id, child.memberId));
    expect(m?.ageBand).toBe("child");
  });

  it("carries the mark from a draft onto the filed book", async () => {
    const made = await h.call("POST", "/catalog/drafts", {
      cookie: staff,
      body: { isbn: "9780141439518" },
    });
    expect(made.status).toBe(201);
    const filed = await h.call("POST", `/catalog/drafts/${made.json.id}/file`, {
      cookie: staff,
      body: {
        fields: { title: "A Marked Book", authors: [], ageBand: "child" },
        copies: 1,
        shelf: "B-6",
      },
    });
    expect(filed.status).toBe(200);
    const [e] = await h.db
      .select()
      .from(edition)
      .where(eq(edition.id, filed.json.editionId));
    expect(e?.ageBand).toBe("child");
    expect(await listDrafts(h.db, await h.actorFor("ravi"))).toEqual([]);
  });
});
