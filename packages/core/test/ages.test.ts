import { auditLog, edition, member, searchLog } from "@kosha/db";
import { and, count, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import { readerBand, setMemberAgeBand, setWorkAgeBand } from "../src/ages";
import {
  getEdition,
  getWork,
  listCopies,
  listEditions,
  searchCatalog,
} from "../src/catalog";
import { workIdFor } from "../src/demo/seed";
import { placeHold } from "../src/holds";
import { createProposal } from "../src/proposals";
import { recommendationsFor } from "../src/recommendations";
import { similarWorks } from "../src/similar";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
/** Aisha, as if her card were a child's. */
let child: Actor;
const now = demoNow();
beforeAll(async () => {
  t = await seededDb();
});
beforeEach(async () => {
  await t.reset();
  await t.db
    .update(member)
    .set({ ageBand: "child" })
    .where(eq(member.id, t.aisha.memberId));
  child = await t.actorFor(t.aisha.memberId);
});
afterAll(async () => {
  await t.close();
});

const lib = () => t.summary.libraryId;
const titles = async (q: string, age: "child" | "teen" | "adult") =>
  (
    await searchCatalog(t.db, { libraryId: lib(), q, age, log: false })
  ).items.map((i) => i.title);

describe("readerBand", () => {
  it("is the member's own band; staff and visitors read as adults", () => {
    expect(readerBand(child)).toBe("child");
    expect(readerBand({ ...t.ravi, ageBand: "child" })).toBe("adult");
    expect(readerBand(null)).toBe("adult");
  });
});

describe("what a young reader sees", () => {
  it("search: only books marked for them, and an unmarked book stays hidden", async () => {
    expect(await titles("matilda", "child")).toContain("Matilda");
    expect(await titles("animal farm", "child")).not.toContain("Animal Farm");
    expect(await titles("animal farm", "teen")).toContain("Animal Farm");
    expect(await titles("sacred games", "teen")).not.toContain("Sacred Games");
    expect(await titles("sacred games", "adult")).toContain("Sacred Games");
  });

  it("search: the total and the books found by meaning are filtered too", async () => {
    const r = await searchCatalog(t.db, {
      libraryId: lib(),
      q: "zzzz qqqq",
      age: "child",
      log: false,
      semantic: async () => [workIdFor("sacred-games"), workIdFor("matilda")],
    });
    expect(r.items.map((i) => i.title)).toEqual(["Matilda"]);
    expect(r.total).toBe(1);
    const hidden = await searchCatalog(t.db, {
      libraryId: lib(),
      q: "sacred games",
      age: "child",
      log: false,
    });
    expect(hidden.items.map((i) => i.title)).not.toContain("Sacred Games");
    expect(hidden.total).toBe(hidden.items.length);
  });

  it("search: isn't logged, so a hidden book never looks like one to buy", async () => {
    const logged = async () =>
      (await t.db.select({ n: count() }).from(searchLog))[0]?.n;
    const before = await logged();
    await searchCatalog(t.db, {
      libraryId: lib(),
      q: "sacred games",
      age: "child",
    });
    expect(await logged()).toBe(before);
  });

  it("a hidden book reads as not held, by work, edition and copy", async () => {
    const workId = workIdFor("sacred-games");
    const editionId = t.editionId("sacred-games");
    await expect(
      getWork(t.db, { libraryId: lib(), workId, age: "child", now }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      getEdition(t.db, lib(), editionId, "child"),
    ).rejects.toMatchObject({ code: "not_found" });
    const at = { libraryId: lib(), age: "child" as const };
    expect((await listEditions(t.db, { ...at, workId })).items).toEqual([]);
    expect((await listCopies(t.db, { ...at, editionId })).items).toEqual([]);
    expect(
      (await listCopies(t.db, { ...at, editionId: t.editionId("matilda") }))
        .items.length,
    ).toBeGreaterThan(0);
  });

  it("similar books and Home's suggestions hold only marked books", async () => {
    const allowed = new Set(
      (
        await t.db
          .select({ id: edition.id })
          .from(edition)
          .where(eq(edition.ageBand, "child"))
      ).map((e) => e.id),
    );
    const near = [workIdFor("sacred-games")];
    const like = await similarWorks(t.db, {
      libraryId: lib(),
      workId: workIdFor("matilda"),
      age: "child",
      near,
    });
    expect(like.length).toBeGreaterThan(0);
    expect(like.every((s) => allowed.has(s.edition.id))).toBe(true);
    expect(
      await similarWorks(t.db, {
        libraryId: lib(),
        workId: workIdFor("sacred-games"),
        age: "child",
      }),
    ).toEqual([]);
    for (const historyOptIn of [true, false]) {
      await t.db
        .update(member)
        .set({ historyOptIn })
        .where(eq(member.id, child.memberId));
      const r = await recommendationsFor(t.db, child, { now });
      expect(r.items.every((i) => allowed.has(i.id))).toBe(true);
    }
  });

  it("can't hold a hidden book, by hand or through the librarian; staff can for them", async () => {
    const editionId = t.editionId("sacred-games");
    await expect(
      placeHold(t.db, child, { editionId, now }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createProposal(t.db, child, { kind: "hold", editionId }, now),
    ).rejects.toMatchObject({ code: "not_found" });
    const h = await placeHold(t.db, t.ravi, {
      editionId,
      memberId: child.memberId,
      now,
    });
    expect(h.memberId).toBe(child.memberId);
  });
});

describe("setting bands", () => {
  it("staff mark a work, or clear it; it is audited", async () => {
    const workId = workIdFor("clean-code");
    expect(await titles("clean code", "teen")).not.toContain("Clean Code");
    await setWorkAgeBand(t.db, t.ravi, { workId, ageBand: "teen" });
    expect(await titles("clean code", "teen")).toContain("Clean Code");
    await setWorkAgeBand(t.db, t.ravi, { workId, ageBand: null });
    expect(await titles("clean code", "teen")).not.toContain("Clean Code");
    const log = await t.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, "work.age_band"),
          eq(auditLog.entityId, workId),
        ),
      );
    expect(log).toHaveLength(2);
  });

  it("staff set a member's band", async () => {
    const r = await setMemberAgeBand(t.db, t.ravi, {
      memberId: child.memberId,
      ageBand: "teen",
    });
    expect(r).toEqual({ memberId: child.memberId, ageBand: "teen" });
    expect((await t.actorFor(child.memberId)).ageBand).toBe("teen");
  });

  it("members can't, and unknown ids are not found", async () => {
    await expect(
      setMemberAgeBand(t.db, child, {
        memberId: child.memberId,
        ageBand: "adult",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      setWorkAgeBand(t.db, child, {
        workId: workIdFor("sacred-games"),
        ageBand: "child",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      setWorkAgeBand(t.db, t.ravi, { workId: "kosha:nope", ageBand: "child" }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      setMemberAgeBand(t.db, t.ravi, { memberId: "nope", ageBand: "child" }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
