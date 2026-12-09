// Shared lookups used inside transactions.
import {
  auditLog,
  type CirculationDb,
  closedDay,
  library,
  policy,
} from "@kosha/db";
import { and, eq } from "drizzle-orm";
import type { Actor } from "./actor";
import type { Calendar } from "./dates";
import { DomainError } from "./errors";
import type { Policy } from "./rules";

export type Db = CirculationDb;

/** Run `fn` in a transaction. Nested calls become savepoints. */
export function inTransaction<T>(
  db: Db,
  fn: (tx: Db) => Promise<T>,
): Promise<T> {
  return db.transaction((tx) => fn(tx as unknown as Db));
}

export async function loadLibrary(db: Db, libraryId: string) {
  const [lib] = await db
    .select()
    .from(library)
    .where(eq(library.id, libraryId));
  if (!lib) throw new DomainError("not_found", "Library not found");
  return lib;
}

export async function loadCalendar(
  db: Db,
  libraryId: string,
  timeZone: string,
): Promise<Calendar> {
  const rows = await db
    .select({ day: closedDay.day })
    .from(closedDay)
    .where(eq(closedDay.libraryId, libraryId));
  return { timeZone, closed: new Set(rows.map((r) => r.day)) };
}

export async function policyFor(
  db: Db,
  libraryId: string,
  memberType: Policy["memberType"],
): Promise<Policy> {
  const [p] = await db
    .select()
    .from(policy)
    .where(
      and(eq(policy.libraryId, libraryId), eq(policy.memberType, memberType)),
    );
  if (!p)
    throw new DomainError(
      "invalid_state",
      `No ${memberType} policy for this library`,
    );
  return p;
}

export async function audit(
  db: Db,
  actor: Actor,
  action: string,
  entity: string,
  entityId: string,
  detail: Record<string, unknown> = {},
) {
  await db.insert(auditLog).values({
    libraryId: actor.libraryId,
    actorMemberId: actor.memberId,
    action,
    entity,
    entityId,
    detail,
  });
}
