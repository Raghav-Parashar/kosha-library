// The pickup shelf (staff): ready holds in their pigeonholes, who they're for and when they lapse.
// Collecting one is a checkout of that copy to that member (loans.ts), which fulfils the hold.
import { copy, edition, hold, member } from "@kosha/db";
import { and, asc, count, eq } from "drizzle-orm";
import { type Actor, requireStaff } from "./actor";
import { type Db, loadLibrary } from "./context";
import { localDate } from "./dates";
import { expireReadyHolds } from "./holds";

export interface PickupSlot {
  holdId: string;
  memberId: string;
  memberName: string;
  cardNumber: string;
  copyId: string | null;
  accessionNo: string | null;
  workId: string;
  title: string;
  authorLine: string;
  pickupShelf: string | null;
  readyUntil: Date | null;
  /** Lapses today (library time): it glows on the shelf. */
  expiresToday: boolean;
}

export interface PickupShelf {
  isDemo: boolean;
  timezone: string;
  ready: PickupSlot[];
  waiting: number;
}

export async function pickupShelf(
  db: Db,
  actor: Actor,
  now = new Date(),
): Promise<PickupShelf> {
  requireStaff(actor);
  await expireReadyHolds(db, { libraryId: actor.libraryId, now });
  const lib = await loadLibrary(db, actor.libraryId);
  const [rows, [w]] = await Promise.all([
    db
      .select({
        holdId: hold.id,
        memberId: hold.memberId,
        memberName: member.displayName,
        cardNumber: member.cardNumber,
        copyId: hold.copyId,
        accessionNo: copy.accessionNo,
        workId: edition.workId,
        title: edition.title,
        authorLine: edition.authorLine,
        pickupShelf: hold.pickupShelf,
        readyUntil: hold.readyUntil,
      })
      .from(hold)
      .innerJoin(member, eq(member.id, hold.memberId))
      .innerJoin(edition, eq(edition.id, hold.editionId))
      .leftJoin(copy, eq(copy.id, hold.copyId))
      .where(and(eq(hold.libraryId, actor.libraryId), eq(hold.status, "ready")))
      .orderBy(asc(hold.pickupShelf), asc(hold.readyUntil), asc(hold.id)),
    db
      .select({ n: count() })
      .from(hold)
      .where(
        and(eq(hold.libraryId, actor.libraryId), eq(hold.status, "waiting")),
      ),
  ]);
  const today = localDate(now, lib.timezone);
  return {
    isDemo: lib.isDemo,
    timezone: lib.timezone,
    ready: rows.map((r) => ({
      ...r,
      expiresToday: r.readyUntil
        ? localDate(r.readyUntil, lib.timezone) <= today
        : false,
    })),
    waiting: w?.n ?? 0,
  };
}
