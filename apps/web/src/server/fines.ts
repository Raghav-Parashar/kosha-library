// The fines room's page data (staff only): open fines with the rule that produced each, and who owes
// it. Names are shown to staff at the desk only; they never leave the server for any AI provider.
import {
  type Actor,
  type Db,
  type FineRule,
  listFines,
  loadLibrary,
  requireStaff,
} from "@kosha/core";
import { member } from "@kosha/db";
import { inArray } from "drizzle-orm";

export interface FinesData {
  isDemo: boolean;
  fines: {
    id: string;
    memberName: string;
    cardNumber: string;
    title: string;
    amountPaise: number;
    rule: FineRule;
    createdAt: string;
  }[];
}

export async function loadFines(db: Db, actor: Actor): Promise<FinesData> {
  requireStaff(actor);
  const [lib, page] = await Promise.all([
    loadLibrary(db, actor.libraryId),
    listFines(db, actor, { status: "open", limit: 50 }),
  ]);
  const ids = [...new Set(page.items.map((f) => f.memberId))];
  const people = ids.length
    ? await db
        .select({
          id: member.id,
          name: member.displayName,
          card: member.cardNumber,
        })
        .from(member)
        .where(inArray(member.id, ids))
    : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  return {
    isDemo: lib.isDemo,
    fines: page.items.map((f) => ({
      id: f.id,
      memberName: byId.get(f.memberId)?.name ?? "A member",
      cardNumber: byId.get(f.memberId)?.card ?? "",
      title: f.edition?.title ?? "A book",
      amountPaise: f.amountPaise,
      rule: f.rule,
      createdAt: f.createdAt.toISOString(),
    })),
  };
}
