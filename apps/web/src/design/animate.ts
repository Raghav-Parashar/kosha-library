"use client";

import { MOTION } from "./motion";

// Small WAAPI helpers that play the catalogue motions. Every value comes from
// MOTION; under reduced motion each helper jumps to the final state.

export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** The date stamp landing: scale 1.6 → .94 → 1 with ink staying on the line. */
export function playStamp(
  el: Element | null,
  scaleFrom: number = MOTION.stamp.keyframes[0].scale,
): Animation | null {
  if (!el || prefersReducedMotion()) return null;
  const [, mid, end] = MOTION.stamp.keyframes;
  return el.animate(
    [
      { scale: scaleFrom, opacity: 0 },
      { scale: mid.scale, opacity: mid.opacity, offset: mid.offset },
      { scale: end.scale, opacity: end.opacity },
    ],
    { duration: MOTION.stamp.duration, easing: MOTION.stamp.ease },
  );
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) =>
    setTimeout(resolve, prefersReducedMotion() ? 0 : ms),
  );
}

/** Resolve when an animation finishes, or at once if there is none. */
export function finished(anim: Animation | null): Promise<void> {
  return anim
    ? anim.finished.then(
        () => undefined,
        () => undefined,
      )
    : Promise.resolve();
}
