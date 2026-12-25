"use client";

import { useEffect, useRef } from "react";
import { MOTION } from "@/design/motion";

/**
 * Global page chrome, mounted once in the root layout:
 * - the scroll ribbon hanging from the top right (page progress),
 * - gilt that catches the light at the cursor (`--gx`),
 * - paper grain switched off on low-end devices,
 * - the offline page (public/sw.js), in production only.
 */
export function PageChrome() {
  const ribbon = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const nav = navigator as Navigator & { deviceMemory?: number };
    if (
      (nav.deviceMemory ?? 8) <= 2 ||
      (navigator.hardwareConcurrency ?? 8) <= 2
    ) {
      root.classList.add("no-grain");
    }

    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let pointerX = -1;

    const paint = () => {
      frame = 0;
      const el = ribbon.current;
      if (el) {
        const max = root.scrollHeight - innerHeight;
        const progress = max > 0 ? scrollY / max : 0;
        el.style.height = `${progress * (innerHeight - MOTION.scrollRibbon.bottomGap)}px`;
      }
      if (pointerX >= 0 && !reduce.matches) {
        root.style.setProperty(
          "--gx",
          `${((pointerX / innerWidth) * 100).toFixed(1)}%`,
        );
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onPointer = (e: PointerEvent) => {
      pointerX = e.clientX;
      schedule();
    };

    addEventListener("scroll", schedule, { passive: true });
    addEventListener("resize", schedule, { passive: true });
    addEventListener("pointermove", onPointer, { passive: true });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", schedule);
      removeEventListener("resize", schedule);
      removeEventListener("pointermove", onPointer);
    };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    // Offline support is an extra: a browser that refuses it still gets the whole library.
    navigator.serviceWorker?.register("/sw.js").catch(() => undefined);
  }, []);

  return <i ref={ribbon} className="scroll-ribbon" aria-hidden="true" />;
}
