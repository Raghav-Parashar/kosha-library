// Reads for the book page (spec §3). Copies and the holds queue for one work, with nothing that
// identifies another member: a copy on loan shows only its due date; a queue row only its place.
import { copy, edition, hold, loan } from "@kosha/db";
import { and, asc, eq, inArray, isNull, notInArray } from "drizzle-orm";
import type { Actor } from "./actor";
import { type Db, loadLibrary } from "./context";
import { localDate } from "./dates";
import { waitForEdition } from "./holds";

const NOT_CIRCULATING = ["lost", "damaged", "withdrawn"] as const;

export interface CopyLine {
  editionId: string;
  accessionNo: string;
  shelf: string;
  status: "available" | "on_loan" | "on_hold_shelf" | "in_transit";
  /** Local due date of the active loan, if the copy is out. Never who has it. */
  dueDate: string | null;
}

export interface QueuePosition {
  position: number;
  lowDays: number;
  highDays: number;
  isDemo: boolean;
  /** True only for the asker's own hold. */
  you: boolean;
}

export interface HoldQueueView {
  total: number;
  /** The edition whose queue this is; null when the work has none. */
  editionId: string | null;
  positions: QueuePosition[];
}

async function editionIdsOf(
  db: Db,
  libraryId: string,
  workId: string,
): Promise<string[]> {
  const rows = await db
    .select({ id: edition.id })
    .from(edition)
    .where(and(eq(edition.libraryId, libraryId), eq(edition.workId, workId)));
  return rows.map((r) => r.id);
}

export async function copiesForWork(
  db: Db,
  libraryId: string,
  workId: string,
  _now = new Date(),
): Promise<CopyLine[]> {
  const editionIds = await editionIdsOf(db, libraryId, workId);
  if (editionIds.length === 0) return [];
  const lib = await loadLibrary(db, libraryId);
  const rows = await db
    .select({
      editionId: copy.editionId,
      accessionNo: copy.accessionNo,
      shelf: copy.shelf,
      status: copy.status,
      dueAt: loan.dueAt,
    })
    .from(copy)
    .leftJoin(loan, and(eq(loan.copyId, copy.id), isNull(loan.returnedAt)))
    .where(
      and(
        inArray(copy.editionId, editionIds),
        notInArray(copy.status, [...NOT_CIRCULATING]),
      ),
    )
    .orderBy(asc(copy.accessionNo));
  return rows.map((r) => ({
    editionId: r.editionId,
    accessionNo: r.accessionNo,
    shelf: r.shelf,
    status: r.status as CopyLine["status"],
    dueDate: r.dueAt ? localDate(r.dueAt, lib.timezone) : null,
  }));
}

/**
 * The holds queue a reader of this work stands in. Holds are kept per edition (positions, waits and
 * the place POST /holds returns all count one edition), so this is one edition's queue: the one the
 * asker holds, else `editionId` (where a new hold would go), else the edition with the most waiting.
 * Positions only, plus `you` for the asker's own place; no member id leaves core.
 */
export async function holdQueue(
  db: Db,
  libraryId: string,
  actor: Actor | null,
  workId: string,
  now = new Date(),
  max = 5,
  editionId: string | null = null,
): Promise<HoldQueueView> {
  const editionIds = await editionIdsOf(db, libraryId, workId);
  if (editionIds.length === 0)
    return { total: 0, positions: [], editionId: null };
  const all = await db
    .select({ editionId: hold.editionId, memberId: hold.memberId })
    .from(hold)
    .where(and(inArray(hold.editionId, editionIds), eq(hold.status, "waiting")))
    .orderBy(asc(hold.createdAt), asc(hold.id));
  const mine = actor
    ? all.find((h) => h.memberId === actor.memberId)?.editionId
    : undefined;
  const counts = new Map<string, number>();
  for (const h of all)
    counts.set(h.editionId, (counts.get(h.editionId) ?? 0) + 1);
  const busiest = [...counts.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  const queueEdition =
    mine ??
    (editionId && editionIds.includes(editionId) ? editionId : null) ??
    busiest ??
    editionIds[0] ??
    null;
  const waiting = all.filter((h) => h.editionId === queueEdition);
  const lib = await loadLibrary(db, libraryId);
  const positions: QueuePosition[] = [];
  for (const [i, h] of waiting.entries()) {
    const position = i + 1;
    const you = actor !== null && h.memberId === actor.memberId;
    if (position > max && !you) continue;
    const w = await waitForEdition(db, lib, h.editionId, position, now);
    positions.push({
      position,
      lowDays: w?.lowDays ?? 0,
      highDays: w?.highDays ?? 0,
      isDemo: w?.isDemo ?? lib.isDemo,
      you,
    });
  }
  return { total: waiting.length, positions, editionId: queueEdition };
}
