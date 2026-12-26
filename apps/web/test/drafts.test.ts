import { getWork } from "@kosha/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadDrafts } from "@/server/drafts";
import { apiHarness, ORIGIN } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
let lookups = 0;
beforeAll(async () => {
  h = await apiHarness({
    subjectLookup: async (s) =>
      s === "Self-help" ? "Self-help techniques" : null,
    isbnLookup: async (isbn) => {
      lookups++;
      return isbn === "9781786330895"
        ? {
            title: "Ikigai",
            authors: ["Héctor García", "Francesc Miralles"],
            publisher: "Hutchinson",
            year: 2017,
            subjects: ["Self-help", "Happiness"],
          }
        : null;
    },
  });
});
afterAll(async () => {
  await h.close();
});

describe("catalogue drafts API", () => {
  it("scan an ISBN, get a checked draft, file it; the book is then in the catalogue", async () => {
    const ravi = await h.actorFor("ravi");
    const before = await loadDrafts(h.db, ravi);
    expect(before.tryIsbns.map((t) => t.isbn)).toContain("9781786330895");

    const { cookie } = await h.signIn("ravi");
    const d = await h.call("POST", "/catalog/drafts", {
      cookie,
      headers: { "idempotency-key": "draft-ikigai" },
      body: { isbn: "978-1-78633-089-5" },
    });
    expect(d.status).toBe(201);
    expect(d.json).toMatchObject({
      source: "openlibrary",
      estimated: ["callNumberClass", "callNumberCutter"],
    });
    expect(d.json.fields.callNumberClass).toBe("158");

    const filed = await h.call("POST", `/catalog/drafts/${d.json.id}/file`, {
      cookie,
      headers: { "idempotency-key": `file-${d.json.id}` },
      body: { copies: 2, shelf: "B-6", fields: { callNumberClass: "158.1" } },
    });
    expect(filed.status).toBe(200);
    expect(filed.json.copies).toHaveLength(2);
    expect(filed.json.subjects).toEqual([
      { given: "Self-help", filed: "Self-help techniques", status: "changed" },
      { given: "Happiness", filed: "Happiness", status: "unknown" },
    ]);

    const w = await getWork(h.db, {
      age: "adult",
      libraryId: h.libraryId,
      workId: filed.json.workId,
    });
    expect(w.title).toBe("Ikigai");
    expect(w.availability.copies).toBe(2);

    const after = await loadDrafts(h.db, ravi);
    expect(after.drafts.some((x) => x.id === d.json.id)).toBe(false);
    expect(after.tryIsbns.map((t) => t.isbn)).not.toContain("9781786330895");
  });

  it("an unknown ISBN drafts by hand; a bad one is refused; members can't draft", async () => {
    const { cookie } = await h.signIn("ravi");
    const manual = await h.call("POST", "/catalog/drafts", {
      cookie,
      headers: { "idempotency-key": "draft-manual" },
      body: { isbn: "0-306-40615-2" },
    });
    expect(manual.json.source).toBe("manual");
    const bad = await h.call("POST", "/catalog/drafts", {
      cookie,
      headers: { "idempotency-key": "draft-bad" },
      body: { isbn: "9781786330896" },
    });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    const aisha = await h.signIn("aisha");
    const refused = await h.call("POST", "/catalog/drafts", {
      cookie: aisha.cookie,
      headers: { "idempotency-key": "draft-aisha" },
      body: { isbn: "9781786330895" },
    });
    expect(refused.status).toBe(403);
    expect(lookups).toBeGreaterThan(0);
  });
});

describe("MARC files API", () => {
  const url = `${ORIGIN}/api/v1/catalog/drafts/marc`;
  const send = (
    cookie: string,
    body: Uint8Array<ArrayBuffer>,
    key = "marc-1",
  ) =>
    h.app.request(url, {
      method: "POST",
      headers: { origin: ORIGIN, cookie, "idempotency-key": key },
      body,
    });

  it("exports the catalogue to staff, and reading it back drafts nothing already held", async () => {
    const { cookie } = await h.signIn("ravi");
    const out = await h.app.request(`${ORIGIN}/api/v1/catalog/export.mrc`, {
      headers: { cookie },
    });
    expect(out.status).toBe(200);
    expect(out.headers.get("content-type")).toBe("application/marc");
    const file = new Uint8Array(await out.arrayBuffer());
    const one = file.slice(0, file.indexOf(0x1d) + 1);
    const r = await send(cookie, one);
    expect(r.status).toBe(201);
    const body = await r.json();
    expect(body.drafts).toEqual([]);
    expect(body.skipped).toHaveLength(1);
    const again = await send(cookie, one);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
  });

  it("refuses members, strangers, large files and files that aren't MARC", async () => {
    const small = new Uint8Array(40);
    const { cookie: member } = await h.signIn("aisha");
    expect((await send(member, small)).status).toBe(403);
    expect((await send("", small)).status).toBe(401);
    for (const cookie of [member, ""]) {
      const r = await h.app.request(`${ORIGIN}/api/v1/catalog/export.mrc`, {
        headers: { cookie },
      });
      expect(r.status).toBe(cookie ? 403 : 401);
    }
    const { cookie } = await h.signIn("ravi");
    expect((await send(cookie, small, "marc-2")).status).toBe(422);
    const big = await send(cookie, new Uint8Array(1_000_001), "marc-3");
    expect(big.status).toBe(422);
  });
});
