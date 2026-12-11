"use client";

import type { QueuePosition } from "@kosha/core";
import type { CSSProperties } from "react";
import { queueRows, waitText } from "./format";
import { ordinalWord } from "./ordinal";

/**
 * The holds queue (artifact `.q`): one row per place, an amber bar sized by the longest wait
 * shown, and the wait in words. Rows show the place and the wait only, never who. Your own row
 * is marigold. Bars grow in after `growDelay` ms (CSS, so they play before hydration and not at
 * all under reduced motion). `youBar` is your place after you join; it rises in.
 */
export function HoldQueue({
  queue,
  isDemo,
  youBar,
  growDelay = 0,
}: {
  queue: { total: number; positions: QueuePosition[] };
  isDemo: boolean;
  youBar: QueuePosition | null;
  growDelay?: number;
}) {
  const joining = youBar !== null && !queue.positions.some((p) => p.you);
  const positions = joining ? [...queue.positions, youBar] : queue.positions;
  const total = queue.total + (joining ? 1 : 0);
  const rows = queueRows(total, positions);

  if (rows.length === 0) return <p className="q-empty">No one is waiting.</p>;

  return (
    <ol
      className="q-list"
      aria-label={`Holds queue, ${isDemo ? "demo estimates" : "estimates"}`}
      style={{ "--q-delay": `${growDelay}ms` } as CSSProperties}
    >
      {rows.map((r) => {
        if (r.kind === "more")
          return (
            <li key={`more-after-${r.after}`} className="q">
              <span>+{r.n} more</span>
            </li>
          );
        const { p } = r;
        const place = ordinalWord(p.position);
        return (
          <li
            key={p.position}
            className="q"
            data-you={p.you || undefined}
            data-new={(joining && p === youBar) || undefined}
          >
            <span>{p.you ? `${place} · you` : `${place} in line`}</span>
            <span className="q-track" aria-hidden="true">
              {r.width !== null && (
                <i
                  className="q-bar"
                  style={
                    { width: `${r.width}%`, "--i": r.bar } as CSSProperties
                  }
                />
              )}
            </span>
            <span className="q-wait">{waitText(p)}</span>
          </li>
        );
      })}
    </ol>
  );
}
