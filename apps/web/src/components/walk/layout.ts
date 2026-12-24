// Where every book stands in the aisle. Pure, so the scene and the tests share it. Metres; the
// aisle runs along -z from 0, shelves face each other across x = 0.

export interface StackBook {
  workId: string;
  title: string;
  authorLine: string;
  cls: string;
  cutter: string;
  availability: { copies: number; available: number; holdsWaiting: number };
}

export interface Placed {
  /** Index into the books given. */
  book: number;
  bay: number;
  side: -1 | 1;
  y: number;
  /** Centre of the spine along the aisle. */
  z: number;
  thickness: number;
  height: number;
}

/** A plain volume with no title: decoration that keeps the other shelves from standing empty. */
export type Filler = Omit<Placed, "book"> & { tone: number };

export interface Bay {
  hundred: number;
  name: string;
  /** First bay of its class: it carries the Dewey sign. */
  sign: boolean;
}

export interface StacksLayout {
  bays: Bay[];
  books: Placed[];
  fillers: Filler[];
}

export const BAY = 1.5;
export const SHELF_FRONT = 1;
const POST = 0.05;
/** Board heights. The two at eye level hold the catalogue's books. */
export const BOARDS = [0.12, 0.56, 1, 1.44, 1.88] as const;
const EYE = [BOARDS[3], BOARDS[2]] as const;

const NAMES = [
  "General works and computing",
  "Philosophy and psychology",
  "Religion",
  "Social sciences",
  "Language",
  "Science",
  "Technology",
  "Arts",
  "Literature",
  "History and geography",
];

export function deweyName(hundred: number): string {
  return NAMES[hundred / 100] ?? "Unclassed";
}

/** 0, 100 … 900 for a call-number class; null when it isn't a Dewey number. */
export function hundredOf(cls: string): number | null {
  const n = Number.parseInt(cls, 10);
  return Number.isFinite(n) && n >= 0 && n < 1000
    ? Math.floor(n / 100) * 100
    : null;
}

/** A steady 0–1 from a string, so a book keeps its size on every visit. */
function steady(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

const sizeOf = (key: string) => ({
  thickness: 0.085 + steady(key) * 0.04,
  height: 0.29 + steady(`${key}h`) * 0.09,
});

/**
 * Books arrive in call-number order. Each Dewey hundred starts a new bay; within a bay the left
 * side fills first, upper eye-level shelf then lower, always left to right as you face it.
 */
export function layoutStacks(books: StackBook[]): StacksLayout {
  const bays: Bay[] = [];
  const placed: Placed[] = [];
  const fillers: Filler[] = [];
  const inner = BAY - POST * 2;

  /** Along the shelf, left to right as you face it: away from the door on the left wall. */
  const zAt = (bay: number, side: -1 | 1, along: number) =>
    side === -1
      ? -(bay * BAY + POST + along)
      : -((bay + 1) * BAY - POST - along);

  type Slot = { bay: number; side: -1 | 1; board: number; used: number };
  let slots: Slot[] = [];
  let at = 0;
  const fill = (slot: Slot) => {
    for (let i = 0; ; i++) {
      const key = `${slot.bay}/${slot.side}/${slot.board}/${i}`;
      const { thickness, height } = sizeOf(key);
      if (slot.used + thickness > inner) return;
      fillers.push({
        bay: slot.bay,
        side: slot.side,
        y: slot.board + height / 2,
        z: zAt(slot.bay, slot.side, slot.used + thickness / 2),
        thickness,
        height,
        tone: steady(`${key}t`),
      });
      slot.used += thickness + 0.003;
    }
  };
  const openBay = (hundred: number) => {
    const bay = bays.length;
    bays.push({
      hundred,
      name: deweyName(hundred),
      sign: bays.at(-1)?.hundred !== hundred,
    });
    slots = [];
    at = 0;
    for (const side of [-1, 1] as const) {
      for (const board of EYE) slots.push({ bay, side, board, used: 0 });
      for (const board of BOARDS)
        if (!EYE.some((e) => e === board)) fill({ bay, side, board, used: 0 });
    }
  };
  const closeBay = () => {
    for (const s of slots) fill(s);
  };

  books.forEach((b, i) => {
    const hundred = hundredOf(b.cls);
    if (hundred === null) return;
    if (bays.at(-1)?.hundred !== hundred) {
      closeBay();
      openBay(hundred);
    }
    const { thickness, height } = sizeOf(b.workId);
    while ((slots[at]?.used ?? 0) + thickness > inner) {
      at++;
      if (at === slots.length) openBay(hundred);
    }
    const s = slots[at] as Slot;
    placed.push({
      book: i,
      bay: s.bay,
      side: s.side,
      y: s.board + height / 2,
      z: zAt(s.bay, s.side, s.used + thickness / 2),
      thickness,
      height,
    });
    s.used += thickness + 0.003;
  });
  closeBay();
  return { bays, books: placed, fillers };
}

/** The camera's z at a walk of 0–1: from just outside the first bay to inside the last. */
export function walkZ(walk: number, bays: number): number {
  const from = 1.6;
  const to = -(bays - 0.9) * BAY;
  return from + (to - from) * walk;
}

/** The walk (0–1) that stands just before `z`, close enough to read its spine. */
export function walkTo(z: number, bays: number): number {
  const span = walkZ(1, bays) - walkZ(0, bays);
  return Math.min(1, Math.max(0, (z + 1.15 - walkZ(0, bays)) / span));
}
