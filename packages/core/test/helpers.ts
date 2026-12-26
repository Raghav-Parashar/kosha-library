import { copy, edition, member } from "@kosha/db";
import { createTestCirculationDb } from "@kosha/db/testing";
import { and, eq } from "drizzle-orm";
import type { Actor } from "../src/actor";
import type { Db } from "../src/context";
import { endOfLocalDay, startOfLocalDay } from "../src/dates";
import {
  DEMO_ANCHOR,
  DEMO_TIMEZONE,
  resetDemo,
  seedDemo,
  stableId,
  workIdFor,
} from "../src/demo/seed";

/** 10:00 IST on the demo anchor day, plus `days`. */
export function demoNow(days = 0, hour = 10): Date {
  return new Date(
    startOfLocalDay(DEMO_ANCHOR, DEMO_TIMEZONE).getTime() +
      (days * 24 + hour) * 3_600_000,
  );
}

export function endOfDay(date: string): Date {
  return endOfLocalDay(date, DEMO_TIMEZONE);
}

/** A PGlite database with migrations and the demo seed, plus the personas as actors. */
export async function seededDb() {
  const t = await createTestCirculationDb();
  const db = t.db as unknown as Db;
  const summary = await seedDemo(db);
  const actorFor = async (memberId: string): Promise<Actor> => {
    const [m] = await db.select().from(member).where(eq(member.id, memberId));
    if (!m) throw new Error(`no member ${memberId}`);
    return {
      userId: m.userId ?? `test-${m.id}`,
      memberId: m.id,
      libraryId: m.libraryId,
      role: m.role,
      ageBand: m.ageBand,
    };
  };
  const aisha = await actorFor(summary.personas.aisha.memberId);
  const ravi = await actorFor(summary.personas.ravi.memberId);
  /** Another (non-persona) member, as an actor. */
  const otherMember = (i: number) => actorFor(stableId("member", i));
  const editionId = (slug: string) => stableId("edition", slug);
  const copiesOf = (slug: string) =>
    db
      .select()
      .from(copy)
      .where(and(eq(copy.editionId, stableId("edition", slug))))
      .orderBy(copy.accessionNo);
  const editionRow = async (slug: string) =>
    (
      await db
        .select()
        .from(edition)
        .where(eq(edition.workId, workIdFor(slug)))
    )[0];
  /** Rebuild the demo library in place (cheaper than a new database per test). */
  const reset = () => resetDemo(db);
  return {
    db,
    summary,
    aisha,
    ravi,
    actorFor,
    otherMember,
    editionId,
    copiesOf,
    editionRow,
    reset,
    close: t.close,
  };
}
