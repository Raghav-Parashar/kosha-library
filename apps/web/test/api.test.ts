import { stableId } from "@kosha/core/demo";
import { copy, loan } from "@kosha/db";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sameSecret } from "@/server/api/routes/system";
import { apiHarness } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
let aisha: string;
let ravi: string;
beforeAll(async () => {
  h = await apiHarness();
  aisha = (await h.signIn("aisha")).cookie;
  ravi = (await h.signIn("ravi")).cookie;
});
afterAll(async () => {
  await h.close();
});

async function someoneElsesLoan() {
  const [l] = await h.db
    .select()
    .from(loan)
    .where(
      and(isNull(loan.returnedAt), eq(loan.memberId, stableId("member", 0))),
    );
  return l?.id as string;
}

describe("system", () => {
  it("reports health", async () => {
    const r = await h.call("GET", "/health");
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: "ok", database: "ok" });
  });

  it("publishes an OpenAPI 3.1 document", async () => {
    const r = await h.call("GET", "/openapi.json");
    expect(r.status).toBe(200);
    expect(r.json.openapi).toBe("3.1.0");
    const paths = Object.keys(r.json.paths);
    for (const p of [
      "/api/v1/health",
      "/api/v1/session/persona",
      "/api/v1/search",
      "/api/v1/works/{id}",
      "/api/v1/editions",
      "/api/v1/copies",
      "/api/v1/loans",
      "/api/v1/loans/{id}/return",
      "/api/v1/loans/{id}/renew",
      "/api/v1/holds",
      "/api/v1/fines/{id}/waive",
      "/api/v1/reports/kpis",
      "/api/v1/reports/buy-next",
      "/api/v1/reports/not-found-searches",
    ]) {
      expect(paths).toContain(p);
    }
    expect(paths.some((p) => p.includes("internal"))).toBe(false);
    expect(r.json.components.securitySchemes.session).toMatchObject({
      in: "cookie",
    });
  });

  it("answers unknown routes with problem+json", async () => {
    const r = await h.call("GET", "/nope");
    expect(r.status).toBe(404);
    expect(r.res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(r.json).toMatchObject({
      status: 404,
      code: "not_found",
      type: "urn:kosha:problem:not_found",
    });
  });
});

describe("session", () => {
  it("signs in a persona with an HttpOnly, SameSite=Lax cookie and no token in the body", async () => {
    const s = await h.signIn("aisha");
    const token = s.setCookie.find((c) => c.startsWith("kosha.session_token="));
    expect(token).toBeDefined();
    expect(token).toMatch(/HttpOnly/i);
    expect(token).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(s.body)).not.toMatch(/token/i);
    expect(s.body).toMatchObject({
      signedIn: true,
      member: { displayName: "Aisha S.", role: "member", persona: "aisha" },
    });
  });

  it("reports who is signed in", async () => {
    expect((await h.call("GET", "/session")).json).toEqual({
      signedIn: false,
      member: null,
    });
    const r = await h.call("GET", "/session", { cookie: ravi });
    expect(r.json.member).toMatchObject({
      displayName: "Ravi K.",
      role: "librarian",
    });
  });

  it("signs out", async () => {
    const s = await h.signIn("aisha");
    const out = await h.call("POST", "/session/sign-out", { cookie: s.cookie });
    expect(out.status).toBe(200);
    expect((await h.call("GET", "/loans", { cookie: s.cookie })).status).toBe(
      401,
    );
  });

  it("validates the persona", async () => {
    const r = await h.call("POST", "/session/persona", {
      body: { persona: "root" },
    });
    expect(r.status).toBe(422);
    expect(r.json.errors[0].path).toBe("persona");
  });
});

describe("catalogue (no sign-in needed)", () => {
  it("searches", async () => {
    const r = await h.call("GET", "/search?q=malgudi");
    expect(r.status).toBe(200);
    expect(r.json.items.map((i: { title: string }) => i.title)).toContain(
      "Malgudi Days",
    );
    expect(r.json.items[0].availability).toBeDefined();
  });

  it("rejects an empty query as problem+json", async () => {
    const r = await h.call("GET", "/search?q=");
    expect(r.status).toBe(422);
    expect(r.res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
  });

  it("shows a work with an estimated wait labelled demo", async () => {
    const r = await h.call("GET", "/works/kosha:atomic-habits");
    expect(r.status).toBe(200);
    expect(r.json.waitForNewHold).toMatchObject({
      kind: "estimate",
      isDemo: true,
      position: 15,
    });
  });

  it("pages editions with cursors", async () => {
    const ids = new Set<string>();
    let cursor = "";
    for (let i = 0; i < 20; i++) {
      const r = await h.call(
        "GET",
        `/editions?limit=50${cursor ? `&cursor=${cursor}` : ""}`,
      );
      for (const e of r.json.items) ids.add(e.id);
      if (!r.json.nextCursor) break;
      cursor = encodeURIComponent(r.json.nextCursor);
    }
    expect(ids.size).toBe(h.seed.editions);
  });

  it("refuses a tampered cursor", async () => {
    const r = await h.call("GET", "/editions?cursor=not-a-cursor");
    expect(r.status).toBe(422);
  });

  it("lists copies of an edition", async () => {
    const r = await h.call(
      "GET",
      `/copies?editionId=${stableId("edition", "clrs")}`,
    );
    expect(r.json.items).toHaveLength(5);
  });
});

describe("circulation as Aisha", () => {
  it("needs a session", async () => {
    const r = await h.call("GET", "/loans");
    expect(r.status).toBe(401);
    expect(r.json.code).toBe("unauthenticated");
  });

  it("lists her loans", async () => {
    const r = await h.call("GET", "/loans", { cookie: aisha });
    expect(
      r.json.items.map((l: { edition: { title: string }; dueDate: string }) => [
        l.edition.title,
        l.dueDate,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["Godaan", "2026-12-10"],
        ["Clean Code", "2026-12-13"],
      ]),
    );
  });

  it("cannot check out or return at all: those are desk actions", async () => {
    // 403 even without an Idempotency-Key, and even for her own loan.
    const bare = await h.call("POST", "/loans", {
      cookie: aisha,
      body: { copyId: stableId("copy", "matilda", 1) },
    });
    expect(bare.status).toBe(403);
    expect(bare.res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(bare.json).toMatchObject({
      code: "forbidden",
      type: "urn:kosha:problem:forbidden",
    });
    const self = await h.call("POST", "/loans", {
      cookie: aisha,
      body: { copyId: stableId("copy", "matilda", 1) },
      headers: { "idempotency-key": "self-checkout" },
    });
    expect(self.status).toBe(403);
    const own = (await h.call("GET", "/loans", { cookie: aisha })).json
      .items[0];
    const ret = await h.call("POST", `/loans/${own.id}/return`, {
      cookie: aisha,
    });
    expect(ret.status).toBe(403);
    expect(ret.json.code).toBe("forbidden");
    const [still] = await h.db.select().from(loan).where(eq(loan.id, own.id));
    expect(still?.returnedAt).toBeNull();
  });

  it("can renew her own loan", async () => {
    const loans = (await h.call("GET", "/loans", { cookie: aisha })).json.items;
    const cc = loans.find(
      (l: { edition: { title: string } }) => l.edition.title === "Clean Code",
    );
    const r = await h.call("POST", `/loans/${cc.id}/renew`, { cookie: aisha });
    expect(r.status).toBe(200);
    expect(r.json.renewals).toBe(1);
  });

  it("places and cancels a hold", async () => {
    const placed = await h.call("POST", "/holds", {
      cookie: aisha,
      body: { editionId: stableId("edition", "klara-and-the-sun") },
    });
    expect(placed.status).toBe(201);
    expect(placed.json).toMatchObject({
      status: "waiting",
      position: 4,
      wait: { kind: "estimate", isDemo: true },
    });
    const cancelled = await h.call("POST", `/holds/${placed.json.id}/cancel`, {
      cookie: aisha,
    });
    expect(cancelled.json.status).toBe("cancelled");
  });
});

describe("authorisation over HTTP (IDOR)", () => {
  it("hides other members' loans, holds and fines from Aisha", async () => {
    const theirs = await someoneElsesLoan();
    expect(
      (await h.call("GET", `/loans/${theirs}`, { cookie: aisha })).status,
    ).toBe(404);
    expect(
      (await h.call("POST", `/loans/${theirs}/return`, { cookie: aisha }))
        .status,
    ).toBe(403);
    expect(
      (await h.call("POST", `/loans/${theirs}/renew`, { cookie: aisha }))
        .status,
    ).toBe(404);
    expect(
      (
        await h.call("GET", `/loans?memberId=${stableId("member", 0)}`, {
          cookie: aisha,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await h.call("GET", `/holds?memberId=${stableId("member", 0)}`, {
          cookie: aisha,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await h.call("GET", `/fines?memberId=${stableId("member", 0)}`, {
          cookie: aisha,
        })
      ).status,
    ).toBe(403);
    const [still] = await h.db.select().from(loan).where(eq(loan.id, theirs));
    expect(still?.returnedAt).toBeNull();
  });

  it("does not let Aisha borrow in someone else's name or open staff tools", async () => {
    const r = await h.call("POST", "/loans", {
      cookie: aisha,
      body: {
        copyId: stableId("copy", "matilda", 1),
        memberId: stableId("member", 3),
      },
      headers: { "idempotency-key": "impersonate" },
    });
    expect(r.status).toBe(403);
    for (const p of [
      "/reports/kpis",
      "/reports/buy-next",
      "/reports/not-found-searches",
    ]) {
      expect((await h.call("GET", p, { cookie: aisha })).status).toBe(403);
    }
    const fines = await h.call("GET", "/fines?status=all", { cookie: ravi });
    const someFine = fines.json.items[0].id;
    expect(
      (await h.call("POST", `/fines/${someFine}/collect`, { cookie: aisha }))
        .status,
    ).toBe(403);
  });

  it("ignores identity smuggled in the body", async () => {
    const r = await h.call("POST", "/holds", {
      cookie: aisha,
      body: {
        editionId: stableId("edition", "the-midnight-library"),
        userId: "demo-ravi",
        role: "admin",
      },
    });
    expect(r.status).toBe(201);
    expect(r.json.memberId).toBe(h.seed.personas.aisha.memberId);
  });
});

describe("staff as Ravi", () => {
  it("requires an Idempotency-Key to check out, and replays a retry", async () => {
    const copyId = stableId("copy", "dune", 1);
    const forAisha = { copyId, memberId: h.seed.personas.aisha.memberId };
    const missing = await h.call("POST", "/loans", {
      cookie: ravi,
      body: forAisha,
    });
    expect(missing.status).toBe(400);
    expect(missing.json.code).toBe("idempotency_key_required");

    const headers = { "idempotency-key": "desk-aisha-dune-1" };
    const first = await h.call("POST", "/loans", {
      cookie: ravi,
      body: forAisha,
      headers,
    });
    expect(first.status).toBe(201);
    expect(first.json.memberId).toBe(h.seed.personas.aisha.memberId);
    const again = await h.call("POST", "/loans", {
      cookie: ravi,
      body: forAisha,
      headers,
    });
    expect(again.status).toBe(201);
    expect(again.json.id).toBe(first.json.id);
    expect(again.res.headers.get("idempotent-replayed")).toBe("true");

    const other = await h.call("POST", "/loans", {
      cookie: ravi,
      body: { ...forAisha, copyId: stableId("copy", "the-hobbit", 1) },
      headers,
    });
    expect(other.status).toBe(422);
    expect(other.json.code).toBe("idempotency_key_reused");
  });

  it("maps refusals to problem+json with a stable code", async () => {
    const r = await h.call("POST", "/loans", {
      cookie: ravi,
      body: {
        copyId: stableId("copy", "atomic-habits", 1),
        memberId: h.seed.personas.aisha.memberId,
      },
      headers: { "idempotency-key": "habits" },
    });
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({
      code: "copy_unavailable",
      type: "urn:kosha:problem:copy_unavailable",
    });
  });

  it("sees KPIs labelled demo, buy-next and not-found searches", async () => {
    const k = await h.call("GET", "/reports/kpis", { cookie: ravi });
    expect(k.json).toMatchObject({ isDemo: true });
    const b = await h.call("GET", "/reports/buy-next", { cookie: ravi });
    expect(b.json.items[0]).toMatchObject({
      title: "Atomic Habits",
      holds: 14,
      copies: 2,
    });
    const n = await h.call("GET", "/reports/not-found-searches", {
      cookie: ravi,
    });
    expect(n.json.items[0]).toMatchObject({ query: "ikigai" });
  });

  it("waives a fine only with a reason", async () => {
    const open = await h.call("GET", "/fines?status=open", { cookie: ravi });
    const id = open.json.items[0].id;
    const bare = await h.call("POST", `/fines/${id}/waive`, {
      cookie: ravi,
      body: { reason: "" },
    });
    expect(bare.status).toBe(422);
    const ok = await h.call("POST", `/fines/${id}/waive`, {
      cookie: ravi,
      body: { reason: "Hostel flooded" },
    });
    expect(ok.json).toMatchObject({
      status: "waived",
      reason: "Hostel flooded",
    });
  });

  it("checks out and returns at the desk", async () => {
    const [free] = await h.db
      .select()
      .from(copy)
      .where(
        and(
          eq(copy.editionId, stableId("edition", "clrs")),
          eq(copy.status, "available"),
        ),
      )
      .limit(1);
    const borrower = stableId("member", 4);
    const out = await h.call("POST", "/loans", {
      cookie: ravi,
      body: { barcode: free?.barcode, memberId: borrower },
      headers: { "idempotency-key": "desk-1" },
    });
    expect(out.status).toBe(201);
    expect(out.json.memberId).toBe(borrower);
    const back = await h.call("POST", `/loans/${out.json.id}/return`, {
      cookie: ravi,
    });
    expect(back.status).toBe(200);
    expect(back.json.loan.returnedAt).not.toBeNull();
  });
});

describe("guards", () => {
  it("refuses writes from untrusted origins", async () => {
    const r = await h.call("POST", "/holds", {
      cookie: aisha,
      body: { editionId: stableId("edition", "dune") },
      headers: { origin: "https://evil.example" },
    });
    expect(r.status).toBe(403);
    expect(r.json.code).toBe("untrusted_origin");
  });

  it("caps writes per demo persona session", async () => {
    const capped = await apiHarness({ demoWritesPerDay: 2 });
    try {
      const s = await capped.signIn("aisha");
      const statuses: number[] = [];
      for (const slug of ["dune", "the-hobbit", "matilda"]) {
        const r = await capped.call("POST", "/holds", {
          cookie: s.cookie,
          body: { editionId: stableId("edition", slug) },
        });
        statuses.push(r.status);
        if (r.status === 429) expect(r.json.code).toBe("demo_write_limit");
      }
      expect(statuses).toEqual([201, 201, 429]);
    } finally {
      await capped.close();
    }
  });

  it("turns persona sign-in off outside demo mode", async () => {
    const prod = await apiHarness({ demoMode: false });
    try {
      const r = await prod.call("POST", "/session/persona", {
        body: { persona: "aisha" },
      });
      expect(r.status).toBe(404);
      expect(r.json.code).toBe("demo_disabled");
    } finally {
      await prod.close();
    }
  });

  it("compares the cron secret in constant time and refuses mismatches", async () => {
    expect(sameSecret("Bearer abc", "Bearer abc")).toBe(true);
    expect(sameSecret("Bearer abd", "Bearer abc")).toBe(false);
    expect(sameSecret("Bearer ab", "Bearer abc")).toBe(false);
    expect(sameSecret("", "Bearer abc")).toBe(false);
    const cron = await apiHarness({ cronSecret: "cron-test-secret" });
    try {
      const auth = (v: string) => ({ headers: { authorization: v } });
      expect((await cron.call("GET", "/internal/demo-reset")).status).toBe(401);
      expect(
        (
          await cron.call(
            "GET",
            "/internal/demo-reset",
            auth("Bearer cron-test-secreT"),
          )
        ).status,
      ).toBe(401);
      expect(
        (await cron.call("GET", "/internal/demo-reset", auth("Bearer cron")))
          .status,
      ).toBe(401);
      const ok = await cron.call(
        "GET",
        "/internal/demo-reset",
        auth("Bearer cron-test-secret"),
      );
      expect(ok.status).toBe(200);
      expect(ok.json).toMatchObject({
        reset: true,
        editions: cron.seed.editions,
      });
    } finally {
      await cron.close();
    }
  });
});
