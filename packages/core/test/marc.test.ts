import { catalogDraft, copy, edition } from "@kosha/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import { discardDraft } from "../src/drafts";
import {
  exportMarc,
  fromMarc,
  importMarc,
  parseMarc,
  writeMarc,
} from "../src/marc";
import { seededDb } from "./helpers";

const S = "\x1f";
const enc = new TextEncoder();
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const fixed = `260101s2017    xx ${" ".repeat(17)}eng d`;
/** A record as another library's system would write it, punctuation and all. */
const ikigai = (over: { isbn?: string; title?: string } = {}) =>
  writeMarc([
    ["001", "x1"],
    ["008", fixed],
    ["020", `  ${S}a${over.isbn ?? "9781786330895"} (hardcover)`],
    ["082", `04${S}a158.1/2${S}223`],
    ["100", `1 ${S}aGarcía, Héctor,${S}eauthor.`],
    [
      "245",
      `10${S}a${over.title ?? "Ikigai :"}${S}bthe Japanese secret /${S}cH. G.`,
    ],
    ["264", ` 1${S}aLondon :${S}bHutchinson,${S}c2017.`],
    ["300", `  ${S}axii, 194 pages ;${S}c21 cm`],
    ["650", ` 0${S}aHappiness.`],
    ["700", `1 ${S}aNarayan, R. K.`],
  ]);

const fieldsOf = (bytes: Uint8Array) => {
  const [r] = parseMarc(bytes);
  if (!r || !("fields" in r)) throw new Error("unreadable");
  return r.fields;
};

let t: Awaited<ReturnType<typeof seededDb>>;
let ravi: Actor;
let aisha: Actor;
beforeAll(async () => {
  t = await seededDb();
  const actor = (who: "ravi" | "aisha", role: Actor["role"]): Actor => ({
    userId: t.summary.personas[who].userId,
    memberId: t.summary.personas[who].memberId,
    libraryId: t.summary.libraryId,
    role,
    ageBand: "adult",
    persona: who,
  });
  ravi = actor("ravi", "librarian");
  aisha = actor("aisha", "member");
});
afterAll(() => t.close());

describe("reading MARC", () => {
  it("takes the fields a draft needs, without cataloguing punctuation", () => {
    expect(fromMarc(fieldsOf(ikigai()))).toEqual({
      isbn13: "9781786330895",
      found: {
        title: "Ikigai",
        subtitle: "the Japanese secret",
        authors: ["Héctor García", "R. K. Narayan"],
        publisher: "Hutchinson",
        year: 2017,
        pages: 194,
        subjects: ["Happiness"],
        language: "en",
        callNumberClass: "158.12",
      },
    });
  });

  it("reports damaged records and still reads the ones after them", () => {
    const bad = enc.encode("not a marc record at all, really\x1d");
    const r = parseMarc(join(bad, enc.encode("\r\n"), ikigai()));
    expect(r.map((x) => "fields" in x)).toEqual([false, true]);
    const cut = parseMarc(ikigai().slice(0, 80));
    expect(cut).toEqual([{ problem: "The record is cut short." }]);
  });

  it("refuses MARC-8 rather than garbling names", () => {
    const b = ikigai();
    b[9] = 0x20;
    expect(parseMarc(b)[0]).toMatchObject({
      problem: expect.stringMatching(/MARC-8/),
    });
  });
});

describe("importMarc", () => {
  it("makes drafts to check, never catalogue entries, and says what it left out", async () => {
    const before = await t.db.$count(edition);
    const [held] = (await t.db.select().from(edition)).filter((e) => e.isbn13);
    const r = await importMarc(t.db, ravi, {
      bytes: join(
        ikigai(),
        ikigai(),
        ikigai({ isbn: "123" }),
        ...(held?.isbn13 ? [ikigai({ isbn: held.isbn13 })] : []),
        ikigai({
          isbn: "9781612680194",
          title: "<b>Rich</b>\u200b Dad /",
        }),
      ),
    });
    expect(r.drafts.map((d) => [d.fields.title, d.source])).toEqual([
      ["Ikigai", "marc"],
      ["Rich Dad", "marc"],
    ]);
    // The class came with the record; only the cutter is Kosha's guess.
    expect(r.drafts[0]?.estimated).toEqual(["callNumberCutter"]);
    expect(r.skipped.map((s) => s.record)).toEqual(held ? [2, 3, 4] : [2, 3]);
    expect(await t.db.$count(edition)).toBe(before);
    for (const d of r.drafts) await discardDraft(t.db, ravi, d.id);
  });

  it("is for staff, and needs a readable file of a sensible size", async () => {
    await expect(
      importMarc(t.db, aisha, { bytes: ikigai() }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      importMarc(t.db, ravi, { bytes: enc.encode("%PDF-1.7 hello") }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    await expect(
      importMarc(t.db, ravi, {
        bytes: join(...Array.from({ length: 101 }, () => ikigai())),
      }),
    ).rejects.toThrow(/up to 100/);
    expect(
      (await t.db.select().from(catalogDraft)).filter(
        (d) => d.source === "marc" && d.status === "draft",
      ),
    ).toEqual([]);
  });
});

describe("exportMarc", () => {
  it("writes every edition and copy so they read back the same", async () => {
    const { bytes, records } = await exportMarc(t.db, ravi);
    const editions = await t.db.select().from(edition);
    expect(records).toBe(editions.length);
    // parseMarc stops just past the import limit, so read the file in pieces.
    const parsed: ReturnType<typeof fieldsOf>[] = [];
    let start = 0;
    while (start < bytes.length) {
      const end = bytes.indexOf(0x1d, start) + 1;
      expect(
        Number(new TextDecoder().decode(bytes.slice(start, start + 5))),
      ).toBe(end - start);
      parsed.push(fieldsOf(bytes.slice(start, end)));
      start = end;
    }
    expect(parsed).toHaveLength(editions.length);
    const byId = new Map(editions.map((e) => [e.id, e]));
    for (const f of parsed) {
      const e = byId.get(f.find((x) => x.tag === "001")?.subs[0]?.[1] ?? "");
      const back = fromMarc(f);
      expect(back.found.authors).toEqual(e?.authors);
      expect(back.isbn13).toBe(e?.isbn13 ?? null);
      expect(back.found).toMatchObject({
        title: e?.title,
        year: e?.year ?? null,
        language: e?.language,
      });
    }
    const holdings = parsed.flat().filter((f) => f.tag === "852");
    expect(holdings).toHaveLength(await t.db.$count(copy));
    await expect(exportMarc(t.db, aisha)).rejects.toMatchObject({
      code: "forbidden",
    });
  });
});
