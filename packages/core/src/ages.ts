// Age bands (spec §8, Children). A child's or teen's account sees only books a person has marked as
// suiting them: a book nobody has marked stays hidden, so a gap in the catalogue never shows an adult
// title. The filter runs inside each query, never afterwards, so totals and pages agree with it.
import { type ageBand, edition, member } from "@kosha/db";
import { and, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { type Actor, isStaff, requireStaff } from "./actor";
import { audit, type Db } from "./context";
import { DomainError } from "./errors";
import { UUID } from "./pagination";

export type AgeBand = (typeof ageBand.enumValues)[number];

/** Whose shelves these are: staff see the whole catalogue, and so does a signed-out visitor (an OPAC). */
export function readerBand(actor: Actor | null): AgeBand {
  return actor && !isStaff(actor) ? actor.ageBand : "adult";
}

/**
 * SQL: this book suits the reader. Bands compare in the enum's order (child, teen, adult); an unmarked
 * book compares as null, which is not a match.
 */
export function suits(
  reader: AgeBand,
  column: SQLWrapper = edition.ageBand,
): SQL {
  return reader === "adult" ? sql`true` : sql`${column} <= ${reader}::age_band`;
}

/** Staff: say who a work suits, on every edition of it held here. Null takes the mark off. */
export async function setWorkAgeBand(
  db: Db,
  actor: Actor,
  input: { workId: string; ageBand: AgeBand | null },
): Promise<{ workId: string; ageBand: AgeBand | null }> {
  requireStaff(actor);
  const rows = await db
    .update(edition)
    .set({ ageBand: input.ageBand })
    .where(
      and(
        eq(edition.libraryId, actor.libraryId),
        eq(edition.workId, input.workId),
      ),
    )
    .returning({ id: edition.id });
  if (rows.length === 0) throw new DomainError("not_found");
  await audit(db, actor, "work.age_band", "work", input.workId, {
    ageBand: input.ageBand,
  });
  return { workId: input.workId, ageBand: input.ageBand };
}

/** Staff: whose shelves a member's account sees. Takes effect on their next request. */
export async function setMemberAgeBand(
  db: Db,
  actor: Actor,
  input: { memberId: string; ageBand: AgeBand },
): Promise<{ memberId: string; ageBand: AgeBand }> {
  requireStaff(actor);
  if (!UUID.test(input.memberId)) throw new DomainError("not_found");
  const [m] = await db
    .update(member)
    .set({ ageBand: input.ageBand })
    .where(
      and(eq(member.id, input.memberId), eq(member.libraryId, actor.libraryId)),
    )
    .returning({ id: member.id });
  if (!m) throw new DomainError("not_found");
  await audit(db, actor, "member.age_band", "member", m.id, {
    ageBand: input.ageBand,
  });
  return { memberId: m.id, ageBand: input.ageBand };
}
