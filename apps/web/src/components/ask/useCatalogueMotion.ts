"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";

/** New cards riffle up in a short stagger; cards that stay but move glide there (FLIP). */
export function useCatalogueMotion(
  list: RefObject<HTMLElement | null>,
  keys: string[],
) {
  const before = useRef(new Map<string, number>());
  const signature = keys.join("|");
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the set or order of cards changes
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const items = [...el.querySelectorAll<HTMLElement>("[data-key]")];
    const R = MOTION.enquiry.riffle;
    const F = MOTION.enquiry.flip;
    // Settle any running animation first, then measure every item once, before animating any.
    for (const item of items) for (const a of item.getAnimations()) a.cancel();
    const tops = items.map((i) => i.getBoundingClientRect().top);
    if (!prefersReducedMotion()) {
      let k = 0;
      items.forEach((item, i) => {
        const top = tops[i] as number;
        const was = before.current.get(item.dataset.key as string);
        if (was === undefined) {
          if (k >= R.max) return;
          item.animate(
            [
              {
                opacity: 0,
                transform: `translateY(${R.y}px) rotate(${R.rotate}deg)`,
              },
              { opacity: 1, transform: "none" },
            ],
            {
              duration: R.duration,
              delay: k++ * R.stagger,
              easing: R.ease,
              fill: "backwards",
            },
          );
        } else if (Math.abs(was - top) > 0.5) {
          item.animate(
            [
              { transform: `translateY(${was - top}px)` },
              { transform: "none" },
            ],
            {
              duration: F.duration,
              easing: F.ease,
            },
          );
        }
      });
    }
    before.current = new Map(
      items.map((item, i) => [item.dataset.key as string, tops[i] as number]),
    );
  }, [signature]);
}
