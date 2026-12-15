"use client";

import { type CSSProperties, type ReactNode, useRef } from "react";
import { useRuledAlign } from "@/design/ruled";
import { Stamp } from "./Stamp";

export interface SlipEntry {
  /** Stable key, e.g. the ISO date. */
  key: string;
  /** What the stamp says, e.g. "24 DEC". */
  stamp: string;
  /** Text after the stamp on the same line, e.g. "renewed". */
  note?: ReactNode;
  /** Animate this stamp landing (new renewals, checkouts). */
  land?: boolean;
  rotate?: number;
}

export interface DateSlipProps {
  /** Header line, e.g. "DATE DUE · GODAAN". */
  heading: string;
  /** Right side of the header, e.g. an accession number. */
  meta?: string;
  entries: SlipEntry[];
  /** Plain lines of text after the stamps (a reserve slip's place and wait), one per rule. */
  rows?: ReactNode[];
  /** Ruled lines to show in total (blank lines fill the rest). */
  lines?: number;
  /** Line pitch in px; every line of text sits on a rule. */
  pitch?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * A date-due slip on a ruled grid (DESIGN.md §6, §7). Every stamp lands on a
 * line; renewals append a new stamped line under the last one.
 */
export function DateSlip({
  heading,
  meta,
  entries,
  rows = [],
  lines = 6,
  pitch = 24,
  className,
  style,
}: DateSlipProps) {
  const ref = useRef<HTMLDivElement>(null);
  useRuledAlign(ref);
  const blanks = Math.max(0, lines - 1 - entries.length - rows.length);
  return (
    <div
      ref={ref}
      className={`ruled border border-ink/15 bg-[#fffdf7] py-1.5 pr-3 pl-3.5 font-mono text-[13px] text-[#1c1a17] ${className ?? ""}`}
      style={
        {
          "--L": `${pitch}px`,
          "--rc": "rgba(44,74,122,.24)",
          lineHeight: `${pitch}px`,
          ...style,
        } as CSSProperties
      }
    >
      <div
        data-first
        className="flex justify-between font-semibold text-[11px] text-[#5c554b] tracking-[.06em]"
      >
        <span className="min-w-0 truncate" title={heading}>
          {heading}
        </span>
        {meta && <span className="flex-none pl-2">{meta}</span>}
      </div>
      {entries.map((e) => (
        <div key={e.key} className="flex items-baseline gap-2">
          <span>
            <Stamp
              land={e.land}
              rotate={e.rotate ?? -3}
              className="text-[12px] leading-[18px]"
            >
              {e.stamp}
            </Stamp>
          </span>
          {e.note && (
            <span className="text-[12px] text-[#5c554b]">{e.note}</span>
          )}
        </div>
      ))}
      {rows.map((row, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are fixed lines of one slip
        <div key={i} className="text-[12.5px]">
          {row}
        </div>
      ))}
      {Array.from({ length: blanks }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blank ruled lines have no identity
        <div key={i} aria-hidden="true">
          &nbsp;
        </div>
      ))}
    </div>
  );
}
