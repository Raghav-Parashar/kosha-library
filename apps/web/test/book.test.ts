import { workIdFor } from "@kosha/core/demo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ordinal, ordinalWord } from "@/components/book/ordinal";
import { loadBook } from "@/server/book";
import { apiHarness, demoNow } from "./harness";

describe("ordinal", () => {
  it.each([
    [1, "1ST"],
    [2, "2ND"],
    [3, "3RD"],
    [4, "4TH"],
    [11, "11TH"],
    [12, "12TH"],
    [13, "13TH"],
    [21, "21ST"],
    [22, "22ND"],
    [23, "23RD"],
    [101, "101ST"],
    [111, "111TH"],
    [112, "112TH"],
  ])("%i → %s", (n, s) => {
    expect(ordinal(n)).toBe(s);
    expect(ordinalWord(n)).toBe(s.toLowerCase());
  });
});

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

async function actor(persona: "aisha" | "ravi") {
  return h.actorFor(persona);
}

describe("loadBook", () => {
  it("returns null for a work the library doesn't hold", async () => {
    expect(
      await loadBook(
        h.db,
        h.libraryId,
        null,
        "kosha:no-such-book",
        demoNow(),
        null,
      ),
    ).toBeNull();
  });

  it("signed out: the book, copies and queue, no 'you'", async () => {
    const b = await loadBook(
      h.db,
      h.libraryId,
      null,
      workIdFor("atomic-habits"),
      demoNow(),
      null,
    );
    expect(b).toMatchObject({
      title: "Atomic Habits",
      signedIn: false,
      you: null,
    });
    expect(b?.queue.total).toBe(14);
    expect(b?.copies.length).toBeGreaterThan(0);
  });

  it("a member with the book on loan sees their loan (Aisha, Godaan)", async () => {
    const b = await loadBook(
      h.db,
      h.libraryId,
      await actor("aisha"),
      workIdFor("godaan"),
      demoNow(),
      null,
    );
    expect(b?.you?.loan).toMatchObject({
      dueDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(b?.you?.hold).toBeNull();
  });

  it("a member with a ready hold sees it (Aisha, The Wild Robot)", async () => {
    const b = await loadBook(
      h.db,
      h.libraryId,
      await actor("aisha"),
      workIdFor("the-wild-robot"),
      demoNow(),
      null,
    );
    expect(b?.you?.hold?.status).toBe("ready");
  });

  it("staff see only their own standing (Ravi)", async () => {
    const b = await loadBook(
      h.db,
      h.libraryId,
      await actor("ravi"),
      workIdFor("godaan"),
      demoNow(),
      null,
    );
    expect(b?.you).toEqual({ hold: null, loan: null });
  });

  it("names no other member anywhere", async () => {
    const b = await loadBook(
      h.db,
      h.libraryId,
      await actor("aisha"),
      workIdFor("atomic-habits"),
      demoNow(),
      null,
    );
    const s = JSON.stringify(b);
    for (const id of await h.allMemberIds()) {
      if (id !== (await actor("aisha")).memberId) expect(s).not.toContain(id);
    }
    expect(s).not.toMatch(/memberId/);
  });
});

describe("placing a hold from the book page", () => {
  it("returns a real place, and loadBook then shows it as yours (Aisha, Klara and the Sun)", async () => {
    const aisha = await actor("aisha");
    const workId = workIdFor("klara-and-the-sun");
    const before = await loadBook(
      h.db,
      h.libraryId,
      aisha,
      workId,
      demoNow(),
      null,
    );
    expect(before?.you?.hold).toBeNull();
    expect(before?.holdEditionId).toEqual(expect.any(String));

    const { cookie } = await h.signIn("aisha");
    const r = await h.call("POST", "/holds", {
      cookie,
      headers: { "idempotency-key": "book-page-test-klara" },
      body: { editionId: before?.holdEditionId },
    });
    expect(r.status).toBe(201);
    expect(r.json.position).toEqual(expect.any(Number));
    expect(r.json.position).toBe((before?.queue.total ?? 0) + 1);

    const after = await loadBook(
      h.db,
      h.libraryId,
      aisha,
      workId,
      demoNow(),
      null,
    );
    expect(after?.you?.hold?.position).toBe(r.json.position);
    expect(after?.queue.positions.find((p) => p.you)?.position).toBe(
      r.json.position,
    );
    expect(JSON.stringify(after?.queue)).not.toMatch(/memberId/);
  });
});
