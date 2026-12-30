// The librarian's answers from records alone: the asker's own fines and holds, open days and rules.
import { listFines } from "@kosha/core";
import { fine } from "@kosha/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { librarianToolsFor } from "@/server/librarian-tools";
import { apiHarness, demoNow } from "./harness";

let h: Awaited<ReturnType<typeof apiHarness>>;
beforeAll(async () => {
  h = await apiHarness({ demoWritesPerDay: 500 });
});
afterAll(async () => {
  await h.close();
});
const toolsFor = async (who: "aisha" | "ravi") =>
  librarianToolsFor(h.db, await h.actorFor(who), demoNow(), null);

describe("records tools", () => {
  it("gives staff their own fines, never everyone's", async () => {
    const ravi = await h.actorFor("ravi");
    expect((await listFines(h.db, ravi)).items.length).toBeGreaterThan(0);
    const mine = await listFines(h.db, ravi, { memberId: ravi.memberId });
    expect(await (await toolsFor("ravi")).myFines()).toHaveLength(
      mine.items.length,
    );
  });

  it("adds up every open fine, however many pages they fill", async () => {
    const aisha = await h.actorFor("aisha");
    const tools = await toolsFor("aisha");
    const before = await tools.myFines();
    const [model] = await h.db.select().from(fine).limit(1);
    if (!model) throw new Error("no fines in the demo");
    // One fine a loan is allowed, so borrow other fines' loans and hand them to Aisha.
    const all = await h.db.select().from(fine);
    for (const f of all)
      await h.db
        .update(fine)
        .set({
          memberId: aisha.memberId,
          status: "open",
          resolvedAt: null,
          resolvedBy: null,
          amountPaise: 100,
        })
        .where(eq(fine.id, f.id));
    const after = await tools.myFines();
    expect(after.length).toBe(all.length);
    expect(after.length).toBeGreaterThan(before.length);
    expect(after.reduce((n, f) => n + f.paise, 0)).toBe(all.length * 100);
  });

  it("gives the reader's own open holds with local dates", async () => {
    const holds = await (await toolsFor("aisha")).myHolds();
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({
      ready: true,
      card: { title: "The Wild Robot" },
      until: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it("gives the open days and the student's rules", async () => {
    const f = await (await toolsFor("aisha")).libraryFacts();
    expect(f.closed.every((c) => c.day >= f.today)).toBe(true);
    expect(f.rules).toMatchObject({ loanDays: 14, maxLoans: 4 });
  });
});
