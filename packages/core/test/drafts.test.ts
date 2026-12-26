// Catalogue drafts: ISBN in, a checked draft out, filed into editions and copies. Staff only.
import { catalogDraft, copy, edition } from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cleanText,
  createDraft,
  discardDraft,
  estimateCallNumber,
  fileDraft,
  listDrafts,
  toIsbn13,
} from "../src/drafts";
import { seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
beforeAll(async () => {
  t = await seededDb();
});
afterAll(async () => {
  await t.close?.();
});

const IKIGAI = "9781786330895";
const found = {
  title: "Ikigai <b>The Japanese secret</b>​",
  authors: ["Héctor García", "Francesc Miralles"],
  publisher: "Hutchinson",
  year: 2017,
  pages: 208,
  subjects: ["Self-help", "Happiness", "Longevity"],
  olWorkId: "OL17801284W",
};

describe("ISBNs and cleaning", () => {
  it("checks ISBN-13s, converts ISBN-10s, refuses bad check digits", () => {
    expect(toIsbn13("978-1-78633-089-5")).toBe(IKIGAI);
    expect(toIsbn13("0-306-40615-2")).toBe("9780306406157");
    expect(toIsbn13("9781786330896")).toBeNull();
    expect(toIsbn13("0306406153")).toBeNull();
    expect(toIsbn13("hello")).toBeNull();
  });

  it("strips markup and invisible characters, and estimates a call number", () => {
    expect(cleanText("Ikigai <b>x</b>​\n  y")).toBe("Ikigai x y");
    expect(estimateCallNumber(["Self-help"], ["Héctor García"])).toEqual({
      callNumberClass: "158",
      callNumberCutter: "GAR",
    });
    expect(
      estimateCallNumber(["Indic fiction"], ["Narayan, R. K."])
        .callNumberCutter,
    ).toBe("NAR");
  });
});

describe("drafts", () => {
  it("drafts from the lookup; call number is marked as estimated; a second scan reuses it", async () => {
    let calls = 0;
    const lookup = async () => {
      calls++;
      return found;
    };
    const d = await createDraft(t.db, t.ravi, {
      isbn: "978-1-78633-089-5",
      lookup,
    });
    expect(d).toMatchObject({
      isbn13: IKIGAI,
      status: "draft",
      source: "openlibrary",
    });
    expect(d.fields.title).toBe("Ikigai The Japanese secret");
    expect(d.fields.callNumberClass).toBe("158");
    expect(d.estimated).toEqual(["callNumberClass", "callNumberCutter"]);
    const again = await createDraft(t.db, t.ravi, { isbn: IKIGAI, lookup });
    expect(again.id).toBe(d.id);
    expect(calls).toBe(1);
    expect((await listDrafts(t.db, t.ravi)).map((x) => x.id)).toContain(d.id);
  });

  it("files the card: an edition and numbered copies on the shelf; the ISBN is then held", async () => {
    const [d] = (await listDrafts(t.db, t.ravi)).filter(
      (x) => x.isbn13 === IKIGAI,
    );
    const filed = await fileDraft(t.db, t.ravi, {
      draftId: d?.id as string,
      fields: { callNumberClass: "158.1" },
      copies: 2,
      shelf: "B-6",
    });
    expect(filed.copies).toHaveLength(2);
    expect(Number(filed.copies[1]?.accessionNo)).toBe(
      Number(filed.copies[0]?.accessionNo) + 1,
    );
    expect(filed.copies[0]?.barcode).toBe(`KL${filed.copies[0]?.accessionNo}`);
    const [e] = await t.db
      .select()
      .from(edition)
      .where(eq(edition.id, filed.editionId));
    expect(e).toMatchObject({
      isbn13: IKIGAI,
      callNumberClass: "158.1",
      workId: "OL17801284W",
    });
    const cs = await t.db
      .select()
      .from(copy)
      .where(eq(copy.editionId, filed.editionId));
    expect(cs.every((c) => c.status === "available" && c.shelf === "B-6")).toBe(
      true,
    );
    await expect(
      createDraft(t.db, t.ravi, { isbn: IKIGAI, lookup: async () => found }),
    ).rejects.toMatchObject({ code: "invalid_state" });
    await expect(
      fileDraft(t.db, t.ravi, {
        draftId: d?.id as string,
        copies: 1,
        shelf: "B-6",
      }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });

  it("an empty lookup gives a draft to fill by hand; it can't be filed without a title", async () => {
    const d = await createDraft(t.db, t.ravi, {
      isbn: "9780306406157",
      lookup: async () => {
        throw new Error("offline");
      },
    });
    expect(d).toMatchObject({ source: "manual", estimated: [] });
    await expect(
      fileDraft(t.db, t.ravi, { draftId: d.id, copies: 1, shelf: "A-1" }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    const gone = await discardDraft(t.db, t.ravi, d.id);
    expect(gone.status).toBe("discarded");
  });

  it("files subjects under their authorised headings, and files anyway when it can't ask", async () => {
    const ask = async (s: string) => {
      if (s === "Down") throw new Error("timeout");
      return (
        {
          Movies: "Motion pictures",
          Film: "Motion pictures",
          Robots: "Robots",
        }[s] ?? null
      );
    };
    const d = await createDraft(t.db, t.ravi, {
      isbn: "9780141439518",
      lookup: async () => ({
        title: "Reels",
        authors: [],
        subjects: ["Movies", "Film", "Robots", "Regency", "Down"],
      }),
    });
    const filed = await fileDraft(t.db, t.ravi, {
      draftId: d.id,
      copies: 1,
      shelf: "A-1",
      subjectLookup: ask,
    });
    expect(filed.subjects.map((s) => s.status)).toEqual([
      "changed",
      "changed",
      "matched",
      "unknown",
      "unchecked",
    ]);
    const [e] = await t.db
      .select()
      .from(edition)
      .where(eq(edition.id, filed.editionId));
    expect(e?.subjects).toEqual([
      "Motion pictures",
      "Robots",
      "Regency",
      "Down",
    ]);
  });

  it("asks nobody for a member, or for a draft that isn't open", async () => {
    let asked = 0;
    const subjectLookup = async () => {
      asked++;
      return null;
    };
    const file = { copies: 1, shelf: "A-1", subjectLookup };
    const [d] = await t.db.select().from(catalogDraft);
    const draftId = d?.id as string;
    expect(d?.status).not.toBe("draft");
    await expect(
      fileDraft(t.db, t.aisha, { draftId, ...file }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      fileDraft(t.db, t.ravi, { draftId, ...file }),
    ).rejects.toMatchObject({ code: "invalid_state" });
    expect(asked).toBe(0);
  });

  it("is staff only and refuses bad input", async () => {
    await expect(
      createDraft(t.db, t.aisha, { isbn: IKIGAI, lookup: async () => found }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(listDrafts(t.db, t.aisha)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      createDraft(t.db, t.ravi, { isbn: "123", lookup: async () => found }),
    ).rejects.toMatchObject({ code: "validation_failed" });
  });
});
