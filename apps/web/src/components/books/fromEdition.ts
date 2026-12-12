import type { ShelfBook } from "./types";

/** Bookcloth colours for books without cover art: deep, desaturated, legible with gilt text. */
const CLOTHS = [
  "#123F3D",
  "#8E2F2A",
  "#2c5a85",
  "#3e6b3a",
  "#7a2131",
  "#4b3d74",
  "#1f2d4d",
  "#6a3b1f",
  "#2e4b3f",
  "#7d2e2e",
  "#3a4a5a",
  "#5a4416",
];

/** A stable bookcloth colour for a work, so a book keeps its colour everywhere. */
export function clothFor(workId: string): string {
  let h = 2166136261;
  for (const ch of workId) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return CLOTHS[(h >>> 0) % CLOTHS.length] as string;
}

export interface EditionLike {
  id: string;
  workId: string;
  title: string;
  authorLine: string;
  pages?: number | null;
  callNumber: { class: string | null; cutter: string | null };
  availability: { copies: number; available: number; holdsWaiting: number };
}

/** Status in words, from real availability. Never invented (DESIGN.md §0.3). */
export function statusOf(
  a: EditionLike["availability"],
): Pick<ShelfBook, "availability" | "statusText"> {
  if (a.copies === 0)
    return {
      availability: "not-held",
      statusText: "not held · suggest a purchase",
    };
  if (a.available > 0)
    return { availability: "on-shelf", statusText: `${a.available} on shelf` };
  if (a.holdsWaiting > 0)
    return {
      availability: "waitlist",
      statusText: `${a.holdsWaiting} waiting · ${a.copies} ${a.copies === 1 ? "copy" : "copies"}`,
    };
  return { availability: "waitlist", statusText: "all copies on loan" };
}

export function shelfBookFrom(e: EditionLike): ShelfBook {
  return {
    id: e.id,
    workId: e.workId,
    title: e.title,
    author: e.authorLine || "Unknown",
    cloth: clothFor(e.workId),
    callNumber: {
      class: e.callNumber.class ?? "",
      cutter: e.callNumber.cutter ?? "",
    },
    ...statusOf(e.availability),
    ...(e.pages ? { pages: e.pages } : {}),
  };
}
