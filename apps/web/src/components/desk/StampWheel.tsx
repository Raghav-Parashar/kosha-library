"use client";

import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";

const W = MOTION.stampWheel;

/** The drum for one digit: spinValues values from (digit + startOffset) mod 10, ending on the digit. */
function drum(digit: number): number[] {
  const seq = Array.from(
    { length: W.spinValues },
    (_, k) => (digit + k + W.startOffset) % 10,
  );
  seq.push(digit);
  return seq;
}

/**
 * A KPI as a rotating date stamp (catalogue "Stamp wheels"): each digit is a 52px drum that rolls
 * to its number over 900 + i·160 ms with `wheel`; KPIs start `staggerPerKpi` apart. Commas are
 * static gaps. The figure is drawn at rest, so it reads correctly before scripts run and under
 * reduced motion; the roll replays it from the top.
 */
export function StampWheel({
  value,
  index,
  delay = 0,
  className,
}: {
  value: number;
  /** Position among the KPIs, for the stagger. */
  index: number;
  delay?: number;
  className?: string;
}) {
  const text = new Intl.NumberFormat("en-IN").format(value);
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const cols = el.querySelectorAll<HTMLElement>("[data-drum]");
    const anims = [...cols].map((col, i) => {
      const n = Number(col.dataset.drum);
      return col.animate(
        [
          { transform: "translateY(0)" },
          { transform: `translateY(${-W.digitHeight * (n - 1)}px)` },
        ],
        {
          duration: W.duration + i * W.perDigit,
          delay: delay + index * W.staggerPerKpi,
          easing: W.ease,
          fill: "backwards",
        },
      );
    });
    return () => {
      for (const a of anims) a.cancel();
    };
  }, [index, delay]);

  return (
    <span ref={ref} className={`stamp-wheel ${className ?? ""}`}>
      <span className="sr-only">{text}</span>
      {[...text].map((ch, i) => {
        if (!/\d/.test(ch))
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: separators sit at fixed places in one number
            <span key={i} className="stamp-wheel-gap" aria-hidden="true">
              {ch}
            </span>
          );
        const seq = drum(Number(ch));
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: digits sit at fixed places in one number
          <span key={i} className="stamp-wheel-digit" aria-hidden="true">
            <span
              data-drum={seq.length}
              className="stamp-wheel-col"
              style={{
                transform: `translateY(${-W.digitHeight * (seq.length - 1)}px)`,
              }}
            >
              {seq.map((d, k) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a drum repeats digits by design
                <span key={k}>{d}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}
