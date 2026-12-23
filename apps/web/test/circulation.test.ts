import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCirculation } from "@/server/circulation";
import { apiHarness, demoNow } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness();
});
afterAll(async () => {
  await h.close();
});

describe("the circulation desk", () => {
  it("scan card, scan copy, lend; scan it again and take it back", async () => {
    const ravi = await h.actorFor("ravi");
    const page = await loadCirculation(h.db, ravi, demoNow());
    expect(page.demo?.cards.map((c) => c.cardNumber)).toContain("CL-S-24-0142");
    const barcode = page.demo?.barcodes[0]?.barcode as string;
    expect(barcode).toBeTruthy();

    const { cookie } = await h.signIn("ravi");
    const m = await h.call("GET", "/desk/member?card=cl-s-24-0142", { cookie });
    expect(m.status).toBe(200);
    expect(m.json.displayName).toBe("Aisha S.");

    const before = await h.call("GET", `/desk/copy?barcode=${barcode}`, {
      cookie,
    });
    expect(before.status).toBe(200);
    expect(before.json.loan).toBeNull();

    const lent = await h.call("POST", "/loans", {
      cookie,
      headers: { "idempotency-key": "circ-test-lend" },
      body: { barcode, memberId: m.json.id },
    });
    expect(lent.status).toBe(201);
    expect(lent.json.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const after = await h.call("GET", `/desk/copy?barcode=${barcode}`, {
      cookie,
    });
    expect(after.json.loan?.id).toBe(lent.json.id);
    expect(JSON.stringify(after.json)).not.toContain(m.json.id);

    const back = await h.call("POST", `/loans/${lent.json.id}/return`, {
      cookie,
      headers: { "idempotency-key": `return-${lent.json.id}` },
    });
    expect(back.status).toBe(200);
    expect(back.json.loan.returnedAt).toBeTruthy();
  });

  it("refuses members at both scanners and says plainly when a card is unknown", async () => {
    const aisha = await h.signIn("aisha");
    expect(
      (
        await h.call("GET", "/desk/member?card=CL-L-0007", {
          cookie: aisha.cookie,
        })
      ).status,
    ).toBe(403);
    expect(
      (await h.call("GET", "/desk/copy?barcode=KL1", { cookie: aisha.cookie }))
        .status,
    ).toBe(403);
    const ravi = await h.signIn("ravi");
    const unknown = await h.call("GET", "/desk/member?card=NO-SUCH", {
      cookie: ravi.cookie,
    });
    expect(unknown.status).toBe(404);
    expect(unknown.json.detail ?? unknown.json.title).toMatch(
      /card|not found/i,
    );
  });
});
