import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BAY,
  hundredOf,
  layoutStacks,
  type StackBook,
  walkTo,
  walkZ,
} from "@/components/walk/layout";
import { loadStacks } from "@/server/stacks";
import { apiHarness } from "./harness";

const book = (i: number, cls: string): StackBook => ({
  workId: `w${i}`,
  title: `Book ${i}`,
  authorLine: "A",
  cls,
  cutter: "AAA",
  availability: { copies: 1, available: 1, holdsWaiting: 0 },
});

describe("walk the shelves: where books stand", () => {
  it("reads the Dewey hundred of a class", () => {
    expect(hundredOf("823.912")).toBe(800);
    expect(hundredOf("005.1")).toBe(0);
    expect(hundredOf("FIC")).toBeNull();
  });

  it("starts a bay per class, runs on to another when full, and signs only the first", () => {
    const books = [
      book(0, "005"),
      ...Array.from({ length: 80 }, (_, i) => book(i + 1, "823")),
    ];
    const l = layoutStacks(books);
    expect(l.books).toHaveLength(81);
    expect(l.bays[0]).toMatchObject({ hundred: 0, sign: true });
    expect(l.bays.slice(1).every((b) => b.hundred === 800)).toBe(true);
    expect(l.bays.length).toBeGreaterThan(2);
    expect(l.bays.filter((b) => b.sign)).toHaveLength(2);
  });

  it("keeps every book inside its bay and never overlaps two volumes", () => {
    const l = layoutStacks(
      Array.from({ length: 120 }, (_, i) => book(i, i < 7 ? "150" : "823")),
    );
    const rows = new Map<string, { a: number; b: number }[]>();
    for (const v of [...l.books, ...l.fillers]) {
      const a = v.z - v.thickness / 2;
      const b = v.z + v.thickness / 2;
      expect(a).toBeGreaterThanOrEqual(-(v.bay + 1) * BAY);
      expect(b).toBeLessThanOrEqual(-v.bay * BAY);
      const key = `${v.bay}/${v.side}/${(v.y - v.height / 2).toFixed(2)}`;
      rows.set(key, [...(rows.get(key) ?? []), { a, b }]);
    }
    for (const row of rows.values()) {
      row.sort((x, y) => x.a - y.a);
      for (let i = 1; i < row.length; i++)
        expect(row[i]?.a).toBeGreaterThan(row[i - 1]?.b ?? 0);
    }
  });

  it("walks to just before a book", () => {
    const z = -4;
    expect(walkZ(walkTo(z, 9), 9)).toBeCloseTo(z + 1.15);
    expect(walkTo(-999, 9)).toBe(1);
  });
});

describe("loadStacks", () => {
  let h: Awaited<ReturnType<typeof apiHarness>>;
  beforeAll(async () => {
    h = await apiHarness();
  });
  afterAll(() => h.close());

  it("gives the library's held books in call-number order with true availability", async () => {
    const books = await loadStacks(h.db, h.libraryId, "adult");
    expect(books.length).toBeGreaterThan(50);
    expect(books.every((b) => b.availability.copies > 0)).toBe(true);
    const classes = books.map((b) => Number.parseFloat(b.cls));
    expect(classes).toEqual([...classes].sort((a, b) => a - b));
  });
});
