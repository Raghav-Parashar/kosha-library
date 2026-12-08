// The concurrency test on a real Postgres: parallel connections, real `SELECT … FOR UPDATE` waits.
// Runs only when TEST_DATABASE_URL points at a throwaway database (it resets the demo library there).
//   TEST_DATABASE_URL=postgres://kosha:kosha@localhost:54330/kosha_test pnpm --filter @kosha/core test
import { loan, member } from "@kosha/db";
import { createCirculationDb, migrateCirculation } from "@kosha/db/client";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import type { Db } from "../src/context";
import { resetDemo, stableId } from "../src/demo/seed";
import { checkout } from "../src/loans";
import { demoNow } from "./helpers";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("simultaneous checkouts on Postgres", () => {
  let client: ReturnType<typeof createCirculationDb>;
  let db: Db;
  beforeAll(async () => {
    await migrateCirculation(url as string);
    client = createCirculationDb(url as string, 12);
    db = client.db as unknown as Db;
    await resetDemo(db);
  });
  afterAll(async () => {
    await client?.pool.end();
  });

  it("ten members, one copy, ten connections: exactly one loan", async () => {
    const copyId = stableId("copy", "the-hobbit", 1);
    const members = await db
      .select()
      .from(member)
      .where(eq(member.memberType, "student"));
    const actors: Actor[] = members
      .filter((m) => !m.demoPersona)
      .slice(0, 10)
      .map((m) => ({
        userId: m.id,
        memberId: m.id,
        libraryId: m.libraryId,
        role: m.role,
      }));
    const results = await Promise.allSettled(
      actors.map((a, i) =>
        checkout(db, a, {
          copyId,
          idempotencyKey: `race-${i}`,
          now: demoNow(),
        }),
      ),
    );
    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(won).toHaveLength(1);
    expect(
      lost.every(
        (r) => (r.reason as { code?: string }).code === "copy_unavailable",
      ),
    ).toBe(true);
    const active = await db
      .select()
      .from(loan)
      .where(and(eq(loan.copyId, copyId), isNull(loan.returnedAt)));
    expect(active).toHaveLength(1);
  });

  it("one member, ten parallel retries with the same key: one loan", async () => {
    const copyId = stableId("copy", "dune", 1);
    const aisha = (
      await db.select().from(member).where(eq(member.demoPersona, "aisha"))
    )[0];
    const actor: Actor = {
      userId: "demo-aisha",
      memberId: aisha?.id as string,
      libraryId: aisha?.libraryId as string,
      role: "member",
    };
    const loans = await Promise.all(
      Array.from({ length: 10 }, () =>
        checkout(db, actor, {
          copyId,
          idempotencyKey: "retry",
          now: demoNow(),
        }),
      ),
    );
    expect(new Set(loans.map((l) => l.id)).size).toBe(1);
  });
});
