import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiHarness } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("GET /desk/members/{id}/ledger", () => {
  it("gives staff a member's loans, holds and fines, never their history", async () => {
    const aisha = await h.actorFor("aisha");
    const { cookie } = await h.signIn("ravi");
    const r = await h.call("GET", `/desk/members/${aisha.memberId}/ledger`, {
      cookie,
    });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({
      displayName: "Aisha S.",
      keepsHistory: true,
    });
    expect(r.json.loans.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.json)).not.toMatch(/readingLog|borrowed|returned/i);
  });

  it("is refused to members", async () => {
    const ravi = await h.actorFor("ravi");
    const { cookie } = await h.signIn("aisha");
    const r = await h.call("GET", `/desk/members/${ravi.memberId}/ledger`, {
      cookie,
    });
    expect(r.status).toBe(403);
  });
});
