import type { CopyLine, QueuePosition } from "@kosha/core";
import { describe, expect, it } from "vitest";
import {
  copyStatus,
  dayMonth,
  queueRows,
  waitText,
} from "@/components/book/format";

const pos = (
  position: number,
  lowDays: number,
  highDays: number,
  you = false,
): QueuePosition => ({ position, lowDays, highDays, isDemo: true, you });

const copy = (
  status: CopyLine["status"],
  dueDate: string | null = null,
): CopyLine => ({
  editionId: "e",
  accessionNo: "ACC-1",
  shelf: "F-NAR",
  status,
  dueDate,
});

describe("dayMonth", () => {
  it("prints a library-local date as '15 Dec', whatever the server's zone", () => {
    expect(dayMonth("2026-12-15")).toBe("15 Dec");
    expect(dayMonth("2027-01-01")).toBe("1 Jan");
  });
});

describe("copyStatus", () => {
  it("says where each copy is, and only the due date for one on loan", () => {
    expect(copyStatus(copy("available"))).toEqual({
      text: "on shelf",
      tone: "on-shelf",
    });
    expect(copyStatus(copy("on_loan", "2026-12-15")).text).toBe(
      "on loan · due 15 Dec",
    );
    expect(copyStatus(copy("on_loan")).text).toBe("on loan");
    expect(copyStatus(copy("on_hold_shelf")).text).toBe("on the hold shelf");
    expect(copyStatus(copy("in_transit")).text).toBe("in transit");
  });
});

describe("waitText", () => {
  it("is an estimate, and says so when the estimate is missing", () => {
    expect(waitText(pos(1, 9, 16))).toBe("about 9–16 days");
    expect(waitText(pos(1, 4, 4))).toBe("about 4 days");
    expect(waitText(pos(1, 1, 1))).toBe("about 1 day");
    expect(waitText(pos(1, 0, 0))).toBe("wait not known yet");
  });
});

describe("queueRows", () => {
  it("scales bars to the longest wait and draws none for an unknown one", () => {
    const rows = queueRows(3, [pos(1, 2, 5), pos(2, 0, 0), pos(3, 6, 10)]);
    expect(rows).toEqual([
      { kind: "position", p: pos(1, 2, 5), width: 50, bar: 0 },
      { kind: "position", p: pos(2, 0, 0), width: null, bar: null },
      { kind: "position", p: pos(3, 6, 10), width: 100, bar: 1 },
    ]);
  });

  it("ends with '+N more' when the queue is longer than shown", () => {
    const shown = [1, 2, 3, 4, 5].map((n) => pos(n, n, n * 2));
    expect(queueRows(14, shown).at(-1)).toEqual({
      kind: "more",
      n: 9,
      after: 5,
    });
    expect(queueRows(5, shown).some((r) => r.kind === "more")).toBe(false);
  });

  it("counts the gap before your own place further back", () => {
    const shown = [
      ...[1, 2, 3, 4, 5].map((n) => pos(n, n, n)),
      pos(8, 9, 9, true),
    ];
    const rows = queueRows(10, shown);
    expect(
      rows.map((r) => (r.kind === "more" ? `+${r.n}` : r.p.position)),
    ).toEqual([1, 2, 3, 4, 5, "+2", 8, "+2"]);
  });

  it("is empty when no one is waiting", () => {
    expect(queueRows(0, [])).toEqual([]);
  });
});
