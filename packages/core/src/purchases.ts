// Purchase slips from the command centre: a librarian orders more copies of a buy-next title.
// The person's click is the order; nothing here buys anything, it files the slip for acquisitions.
import { copy, edition, hold, purchaseRequest } from "@kosha/db";
import { and, count, eq, inArray, notInArray } from "drizzle-orm";
import { type Actor, requireStaff } from "./actor";
import { type Db, loadLibrary } from "./context";
import { DomainError } from "./errors";
import { waitForEdition } from "./holds";

export interface PurchaseOrder {
  id: string;
  editionId: string;
  title: string;
  author: string | null;
  isbn13: string | null;
  copies: number;
  note: string;
  status: "ordered";
  createdAt: Date;
}

const MAX_COPIES = 50;

/** Staff: file an order for `copies` more copies of an edition, with the queue that justified it. */
export async function orderCopies(
  db: Db,
  actor: Actor,
  input: { editionId: string; copies: number; now?: Date },
): Promise<PurchaseOrder> {
  requireStaff(actor);
  const n = input.copies;
  if (!Number.isInteger(n) || n < 1 || n > MAX_COPIES)
    throw new DomainError(
      "validation_failed",
      `Order between 1 and ${MAX_COPIES} copies.`,
    );
  const [e] = await db
    .select()
    .from(edition)
    .where(
      and(
        eq(edition.id, input.editionId),
        eq(edition.libraryId, actor.libraryId),
      ),
    );
  if (!e) throw new DomainError("not_found");
  const [[h], [c]] = await Promise.all([
    db
      .select({ n: count() })
      .from(hold)
      .where(
        and(
          eq(hold.editionId, e.id),
          inArray(hold.status, ["waiting", "ready"]),
        ),
      ),
    db
      .select({ n: count() })
      .from(copy)
      .where(
        and(
          eq(copy.editionId, e.id),
          notInArray(copy.status, ["lost", "damaged", "withdrawn"]),
        ),
      ),
  ]);
  const holds = h?.n ?? 0;
  const have = c?.n ?? 0;
  const note = `Order ${n} ${n === 1 ? "copy" : "copies"} · ${holds} ${holds === 1 ? "hold" : "holds"} on ${have} ${have === 1 ? "copy" : "copies"} (buy next)`;
  const [row] = await db
    .insert(purchaseRequest)
    .values({
      libraryId: actor.libraryId,
      memberId: actor.memberId,
      editionId: e.id,
      title: e.title,
      author: e.authorLine || null,
      isbn13: e.isbn13,
      note,
      status: "ordered",
      ...(input.now ? { createdAt: input.now } : {}),
    })
    .returning();
  if (!row) throw new DomainError("invalid_state");
  return {
    id: row.id,
    editionId: e.id,
    title: row.title,
    author: row.author,
    isbn13: row.isbn13,
    copies: n,
    note,
    status: "ordered",
    createdAt: row.createdAt,
  };
}

/** Staff: edition ids with an order already filed and not yet received. */
export async function editionsOnOrder(
  db: Db,
  actor: Actor,
): Promise<Set<string>> {
  requireStaff(actor);
  const rows = await db
    .select({ editionId: purchaseRequest.editionId })
    .from(purchaseRequest)
    .where(
      and(
        eq(purchaseRequest.libraryId, actor.libraryId),
        eq(purchaseRequest.status, "ordered"),
      ),
    );
  return new Set(rows.flatMap((r) => (r.editionId ? [r.editionId] : [])));
}

export interface OrderForecast {
  editionId: string;
  waiting: number;
  copies: number;
  extra: number;
  /** Predicted wait for the last place in the queue today, and with `extra` more copies. */
  waitNow: { lowDays: number; highDays: number } | null;
  waitAfter: { lowDays: number; highDays: number } | null;
  isDemo: boolean;
}

/** Staff: what buying `extra` more copies would do to the wait at the back of the queue (estimate). */
export async function orderForecast(
  db: Db,
  actor: Actor,
  input: { editionId: string; extra: number; now?: Date },
): Promise<OrderForecast> {
  requireStaff(actor);
  const now = input.now ?? new Date();
  const [e] = await db
    .select({ id: edition.id })
    .from(edition)
    .where(
      and(
        eq(edition.id, input.editionId),
        eq(edition.libraryId, actor.libraryId),
      ),
    );
  if (!e) throw new DomainError("not_found");
  const lib = await loadLibrary(db, actor.libraryId);
  const [[w], [c]] = await Promise.all([
    db
      .select({ n: count() })
      .from(hold)
      .where(and(eq(hold.editionId, e.id), eq(hold.status, "waiting"))),
    db
      .select({ n: count() })
      .from(copy)
      .where(
        and(
          eq(copy.editionId, e.id),
          notInArray(copy.status, ["lost", "damaged", "withdrawn"]),
        ),
      ),
  ]);
  const waiting = w?.n ?? 0;
  const pick = (x: { lowDays: number; highDays: number } | null) =>
    x ? { lowDays: x.lowDays, highDays: x.highDays } : null;
  const [now0, after] =
    waiting > 0
      ? await Promise.all([
          waitForEdition(db, lib, e.id, waiting, now),
          waitForEdition(db, lib, e.id, waiting, now, input.extra),
        ])
      : [null, null];
  return {
    editionId: e.id,
    waiting,
    copies: c?.n ?? 0,
    extra: input.extra,
    waitNow: pick(now0),
    waitAfter: pick(after),
    isDemo: lib.isDemo,
  };
}
