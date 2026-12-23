import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiHarness } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("privacy centre API", () => {
  it("history off and on, export as a file, then delete", async () => {
    const { cookie } = await h.signIn("aisha");
    const s = await h.call("GET", "/me/privacy", { cookie });
    expect(s.json).toMatchObject({ historyOptIn: true });
    expect(s.json.loggedReads).toBeGreaterThan(0);

    const off = await h.call("PUT", "/me/privacy/history", {
      cookie,
      body: { on: false },
    });
    expect(off.json.historyOptIn).toBe(false);
    const on = await h.call("PUT", "/me/privacy/history", {
      cookie,
      body: { on: true },
    });
    expect(on.json.historyOptIn).toBe(true);

    const x = await h.call("GET", "/me/export", { cookie });
    expect(x.status).toBe(200);
    expect(x.res.headers.get("content-disposition")).toContain("attachment");
    expect(x.json.member.displayName).toBe("Aisha S.");
    expect(JSON.stringify(x.json)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);

    const del = await h.call("POST", "/me/history/delete", {
      cookie,
      headers: { "idempotency-key": "privacy-delete-1" },
    });
    expect(del.status).toBe(200);
    expect(del.json.deletedReads).toBeGreaterThan(0);
    const after = await h.call("GET", "/me/privacy", { cookie });
    expect(after.json).toMatchObject({ loggedReads: 0, linkedReturns: 0 });
  });

  it("needs a session", async () => {
    expect((await h.call("GET", "/me/privacy")).status).toBe(401);
    expect((await h.call("GET", "/me/export")).status).toBe(401);
  });
});
