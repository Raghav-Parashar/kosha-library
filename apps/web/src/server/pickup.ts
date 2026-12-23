// The pickup shelf's page data (staff only), with dates as strings for the client.
import { type Actor, type Db, pickupShelf } from "@kosha/core";

export interface PickupData {
  now: string;
  timezone: string;
  isDemo: boolean;
  waiting: number;
  ready: {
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
    readyUntil: string | null;
    expiresToday: boolean;
  }[];
}

export async function loadPickup(
  db: Db,
  actor: Actor,
  now: Date = new Date(),
): Promise<PickupData> {
  const s = await pickupShelf(db, actor, now);
  return {
    now: now.toISOString(),
    timezone: s.timezone,
    isDemo: s.isDemo,
    waiting: s.waiting,
    ready: s.ready.map((r) => ({
      ...r,
      readyUntil: r.readyUntil?.toISOString() ?? null,
    })),
  };
}
