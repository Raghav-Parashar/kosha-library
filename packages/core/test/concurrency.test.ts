// Two people reaching for the same copy at the same moment get exactly one loan (spec §10).
// PGlite runs transactions one after another; test/concurrency.pg.test.ts repeats this on a real
// Postgres with parallel connections and row locks when TEST_DATABASE_URL is set.
import { copy, hold, loan } from "@kosha/db";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/demo/catalogue";
import { placeHold } from "../src/holds";
import { checkout } from "../src/loans";
import { demoNow, seededDb } from "./helpers";

let t: Awaited<ReturnType<typeof seededDb>>;
let fresh = true;
beforeAll(async () => {
  t = await seededDb();
});
beforeEach(async () => {
  if (!fresh) await t.reset();
  fresh = false;
});
afterAll(async () => {
  await t.close();
});

describe("simultaneous checkouts", () => {
  it("two desks lending one copy to two members: exactly one loan", async () => {
    const [c] = (await t.copiesOf("the-hobbit")).filter(
      (x) => x.status === "available",
    );
    const a = await t.otherMember(6);
    const b = await t.otherMember(7);
    const results = await Promise.allSettled([
      checkout(t.db, t.ravi, {
        memberId: a.memberId,
        copyId: c?.id as string,
        idempotencyKey: "a",
        now: demoNow(),
      }),
      checkout(t.db, t.ravi, {
        memberId: b.memberId,
        copyId: c?.id as string,
        idempotencyKey: "b",
        now: demoNow(),
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(
      (r) => r.status === "rejected",
    ) as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "copy_unavailable" });
    const active = await t.db
      .select()
      .from(loan)
      .where(and(eq(loan.copyId, c?.id as string), isNull(loan.returnedAt)));
    expect(active).toHaveLength(1);
  });

  it("a retried request with the same key makes one loan", async () => {
    const [c] = (await t.copiesOf("dune")).filter(
      (x) => x.status === "available",
    );
    const tries = await Promise.all(
      Array.from({ length: 5 }, () =>
        checkout(t.db, t.ravi, {
          memberId: t.aisha.memberId,
          copyId: c?.id as string,
          idempotencyKey: "same",
          now: demoNow(),
        }),
      ),
    );
    expect(new Set(tries.map((l) => l.id)).size).toBe(1);
  });

  it("the database refuses a second active loan even without the lock", async () => {
    const [c] = (await t.copiesOf("matilda")).filter(
      (x) => x.status === "available",
    );
    const row = {
      libraryId: t.aisha.libraryId,
      copyId: c?.id as string,
      memberId: t.aisha.memberId,
      issuedAt: demoNow(),
      dueAt: demoNow(14),
    };
    await t.db.insert(loan).values(row);
    await expect(
      t.db.insert(loan).values({ ...row, memberId: t.ravi.memberId }),
    ).rejects.toThrow();
  });

  it("two holds racing for the last copy on the shelf: one ready, one waiting", async () => {
    let slug = "";
    let copies: Awaited<ReturnType<typeof t.copiesOf>> = [];
    for (const e of CATALOGUE.filter((x) => x.copies === 1)) {
      copies = await t.copiesOf(e.slug);
      if (copies[0]?.status === "available") {
        slug = e.slug;
        break;
      }
    }
    expect(slug).not.toBe("");
    const a = await t.otherMember(8);
    const b = await t.otherMember(9);
    const holds = await Promise.all([
      placeHold(t.db, a, { editionId: t.editionId(slug), now: demoNow() }),
      placeHold(t.db, b, { editionId: t.editionId(slug), now: demoNow() }),
    ]);
    expect(holds.map((h) => h.status).sort()).toEqual(["ready", "waiting"]);
    const ready = await t.db
      .select()
      .from(hold)
      .where(
        and(eq(hold.editionId, t.editionId(slug)), eq(hold.status, "ready")),
      );
    expect(ready).toHaveLength(1);
    const [c] = await t.db
      .select()
      .from(copy)
      .where(eq(copy.id, copies[0]?.id as string));
    expect(c?.status).toBe("on_hold_shelf");
  });
});
