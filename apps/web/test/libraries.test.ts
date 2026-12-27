import { createLibrary } from "@kosha/core";
import { copy, edition, loan, member } from "@kosha/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readConfig } from "@/server/config";
import { parseLibraryHosts, slugForHost } from "@/server/library-hosts";
import { apiHarness, demoNow } from "./harness";

const NORTH = { host: "north.example.test" };
const secret = "cron-test-secret";
let h: Awaited<ReturnType<typeof apiHarness>>;
let northId: string;
beforeAll(async () => {
  h = await apiHarness({
    libraryHosts: { "north.example.test": "north" },
    cronSecret: secret,
  });
  const north = await createLibrary(h.db, { slug: "north", name: "North" });
  northId = north.id;
  const [e] = await h.db
    .insert(edition)
    .values({ libraryId: northId, workId: "kosha:godaan", title: "Godaan" })
    .returning();
  const [c] = await h.db
    .insert(copy)
    .values({
      libraryId: northId,
      editionId: e?.id as string,
      accessionNo: "N1",
      barcode: "N1",
      shelf: "A",
    })
    .returning();
  const [m] = await h.db
    .insert(member)
    .values({ libraryId: northId, displayName: "N", cardNumber: "N-1" })
    .returning();
  await h.db.insert(loan).values({
    libraryId: northId,
    copyId: c?.id as string,
    memberId: m?.id as string,
    issuedAt: demoNow(-40),
    dueAt: demoNow(-10),
  });
});
afterAll(() => h.close());

describe("several libraries on one deployment", () => {
  it("serves each address its own shelves, and any other address the default", async () => {
    const titles = async (headers?: Record<string, string>) =>
      (
        await h.call(
          "GET",
          "/search?q=clean%20code",
          headers ? { headers } : {},
        )
      ).json.items.length;
    expect(await titles()).toBeGreaterThan(0);
    expect(await titles(NORTH)).toBe(0);
    expect(await titles({ host: "elsewhere.example" })).toBeGreaterThan(0);
    const mine = await h.call("GET", "/search?q=godaan", { headers: NORTH });
    expect(mine.json.items).toHaveLength(1);
  });

  it("gives a session no rights in a library its user isn't a member of", async () => {
    const { cookie } = await h.signIn("ravi");
    expect((await h.call("GET", "/reports/kpis", { cookie })).status).toBe(200);
    for (const path of ["/reports/kpis", "/loans", "/catalog/export.mrc"])
      expect(
        (await h.call("GET", path, { cookie, headers: NORTH })).status,
      ).toBe(401);
    const persona = await h.call("POST", "/session/persona", {
      body: { persona: "ravi" },
      headers: NORTH,
    });
    expect(persona.status).toBe(404);
  });

  it("runs the daily job for all of them, and one failure doesn't stop the rest", async () => {
    const run = () =>
      h.call("GET", "/internal/daily", {
        headers: { authorization: `Bearer ${secret}` },
      });
    const ok = await run();
    expect(ok.status).toBe(200);
    expect(ok.json.libraries).toMatchObject([
      { library: "central" },
      { library: "north", overdueQueued: 1 },
    ]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The database refuses the default library a new notice, and it has one to write.
    await h.db.execute(sql`
      create function refuse() returns trigger language plpgsql
      as $$ begin raise exception 'no'; end $$`);
    await h.db.execute(
      sql.raw(
        `create trigger refuse before insert on notification for each row when (new.library_id = '${h.libraryId}') execute function refuse()`,
      ),
    );
    await h.db.update(loan).set({ dueAt: demoNow(-9) });
    const bad = await run();
    expect(bad.status).toBe(500);
    expect(bad.json.libraries).toMatchObject([
      { library: "central", failed: true },
      { library: "north", overdueQueued: 1 },
    ]);
  });
});

describe("the site's own address on Vercel", () => {
  it("is used until BETTER_AUTH_URL says otherwise", () => {
    const vercel = {
      NODE_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "kosha.vercel.app",
      VERCEL_BRANCH_URL: "kosha-git-x.vercel.app",
    } as const;
    const url = (env: Partial<NodeJS.ProcessEnv>) =>
      readConfig({ ...vercel, ...env }).baseURL;
    expect(url({ VERCEL_ENV: "production" })).toBe("https://kosha.vercel.app");
    expect(url({ VERCEL_ENV: "preview" })).toBe(
      "https://kosha-git-x.vercel.app",
    );
    expect(
      url({ VERCEL_ENV: "production", BETTER_AUTH_URL: "https://own.example" }),
    ).toBe("https://own.example");
    expect(url({})).toBe("http://localhost:3000");
  });
});

describe("KOSHA_LIBRARY_HOSTS", () => {
  it("reads host=library pairs and refuses anything else", () => {
    const hosts = parseLibraryHosts(" North.Example.org=north, b.test:3000=b ");
    expect(slugForHost(hosts, "NORTH.example.org")).toBe("north");
    expect(slugForHost(hosts, "b.test:3000")).toBe("b");
    expect(slugForHost(hosts, "toString")).toBeUndefined();
    expect(slugForHost(hosts, null)).toBeUndefined();
    expect(() => parseLibraryHosts("north")).toThrow(/host=library/);
  });

  it("trusts each library's own address for writes", () => {
    const c = readConfig({
      NODE_ENV: "production",
      BETTER_AUTH_URL: "https://kosha.example",
      KOSHA_LIBRARY_HOSTS: "north.example.org=north",
    });
    expect(c.trustedOrigins).toEqual([
      "https://kosha.example",
      "https://north.example.org",
    ]);
  });
});
