// How the book page words its copies and its queue. Pure, so the server spread and the client
// queue print the same thing. Waits are estimates ("about"); a copy on loan shows only its date.
import type { CopyLine, QueuePosition } from "@kosha/core";

/**
 * "15 Dec". `date` is already the library's local date (core prints due dates in the library's
 * time zone), so it is read at UTC noon and printed in UTC: no server zone can move the day.
 */
export function dayMonth(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

export type CopyTone = "on-shelf" | "out" | "waiting" | "moving";

/** A copy's status in words. Never who has it. */
export function copyStatus(c: CopyLine): { text: string; tone: CopyTone } {
  switch (c.status) {
    case "available":
      return { text: "on shelf", tone: "on-shelf" };
    case "on_loan":
      return {
        text: c.dueDate ? `on loan · due ${dayMonth(c.dueDate)}` : "on loan",
        tone: "out",
      };
    case "on_hold_shelf":
      return { text: "on the hold shelf", tone: "waiting" };
    case "in_transit":
      return { text: "in transit", tone: "moving" };
  }
}

/** 0–0 days is core's way of saying it had no estimate (Task 1 finding). */
export function waitKnown(p: Pick<QueuePosition, "lowDays" | "highDays">) {
  return p.lowDays > 0 || p.highDays > 0;
}

export function waitText(
  p: Pick<QueuePosition, "lowDays" | "highDays">,
): string {
  if (!waitKnown(p)) return "wait not known yet";
  if (p.lowDays === p.highDays)
    return `about ${p.highDays} ${p.highDays === 1 ? "day" : "days"}`;
  return `about ${p.lowDays}–${p.highDays} days`;
}

export type QueueRow =
  | {
      kind: "position";
      p: QueuePosition;
      /** Bar width as % of the track, scaled to the longest wait shown; null when unknown. */
      width: number | null;
      /** Index among the drawn bars, for the stagger; null when there is no bar. */
      bar: number | null;
    }
  | {
      kind: "more";
      n: number /** the place this gap follows */;
      after: number;
    };

/**
 * The rows of the queue in order. Places core left out (it sends the first few, plus your own)
 * become "+N more" rows, so the count stays true without naming anyone.
 */
export function queueRows(
  total: number,
  positions: QueuePosition[],
): QueueRow[] {
  const sorted = [...positions].sort((a, b) => a.position - b.position);
  const maxHigh = Math.max(
    0,
    ...sorted.filter(waitKnown).map((p) => p.highDays),
  );
  const rows: QueueRow[] = [];
  let last = 0;
  let bar = 0;
  for (const p of sorted) {
    const gap = p.position - last - 1;
    if (gap > 0) rows.push({ kind: "more", n: gap, after: last });
    const known = waitKnown(p) && maxHigh > 0;
    rows.push({
      kind: "position",
      p,
      width: known ? Math.round((p.highDays / maxHigh) * 1000) / 10 : null,
      bar: known ? bar++ : null,
    });
    last = p.position;
  }
  if (total > last) rows.push({ kind: "more", n: total - last, after: last });
  return rows;
}
