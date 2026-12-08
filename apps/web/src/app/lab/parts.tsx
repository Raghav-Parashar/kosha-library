"use client";

import { type ReactNode, useRef, useState } from "react";
import { KoshaLockup } from "@/components/brand/KoshaMark";
import { useRuledAlign } from "@/design/ruled";

/** The mark hero on bookcloth, with a replay for the build animation. */
export function MarkStage() {
  const [run, setRun] = useState(0);
  return (
    <div className="cloth relative grid min-h-[min(60vh,520px)] place-items-center overflow-hidden rounded-[18px] px-5 py-10">
      <KoshaLockup
        key={run}
        variant="gilt"
        build={run ? "always" : "session"}
        markSize="clamp(64px, 17vw, 150px)"
      />
      <button
        type="button"
        onClick={() => setRun((n) => n + 1)}
        className="absolute right-4 bottom-3.5 min-h-11 rounded-control border border-ink/25 bg-sheet px-4 font-semibold text-[15px] text-ink"
      >
        Replay the build
      </button>
    </div>
  );
}

/** A ruled slip whose lines are aligned to its text baselines. */
export function RuledSlip({
  pitch,
  ruleColor,
  className,
  children,
  head,
}: {
  pitch: number;
  ruleColor: string;
  className?: string;
  children: ReactNode;
  head?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useRuledAlign(ref);
  return (
    <div
      ref={ref}
      className={`ruled ${className ?? ""}`}
      style={{ ["--L" as string]: `${pitch}px`, ["--rc" as string]: ruleColor }}
    >
      {head && <i className="rule-head" data-off="1" />}
      {children}
    </div>
  );
}
