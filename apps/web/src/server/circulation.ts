// The circulation desk's page data. Staff only. In the shared demo library it also offers a few
// cards and barcodes to try, so a visitor without a scanner can run the desk.
import { type Actor, type Db, loadLibrary, requireStaff } from "@kosha/core";
import { copy, edition, member } from "@kosha/db";
import { and, asc, eq, isNotNull } from "drizzle-orm";

export interface CirculationData {
  now: string;
  timezone: string;
  isDemo: boolean;
  demo: {
    cards: { cardNumber: string; label: string }[];
    barcodes: { barcode: string; title: string }[];
  } | null;
}

export async function loadCirculation(
  db: Db,
  actor: Actor,
  now: Date = new Date(),
): Promise<CirculationData> {
  requireStaff(actor);
  const lib = await loadLibrary(db, actor.libraryId);
  let demo: CirculationData["demo"] = null;
  if (lib.isDemo) {
    const [cards, barcodes] = await Promise.all([
      db
        .select({ cardNumber: member.cardNumber, name: member.displayName })
        .from(member)
        .where(
          and(
            eq(member.libraryId, actor.libraryId),
            isNotNull(member.demoPersona),
          ),
        )
        .orderBy(asc(member.cardNumber)),
      db
        .select({ barcode: copy.barcode, title: edition.title })
        .from(copy)
        .innerJoin(edition, eq(edition.id, copy.editionId))
        .where(
          and(
            eq(copy.libraryId, actor.libraryId),
            eq(copy.status, "available"),
          ),
        )
        .orderBy(asc(copy.accessionNo))
        .limit(3),
    ]);
    demo = {
      cards: cards.map((c) => ({ cardNumber: c.cardNumber, label: c.name })),
      barcodes,
    };
  }
  return {
    now: now.toISOString(),
    timezone: lib.timezone,
    isDemo: lib.isDemo,
    demo,
  };
}
