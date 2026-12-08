"use client";

import { useEffect, useRef } from "react";
import { ENDPAPER_GROUND, ENDPAPER_PALETTE, Marble } from "./marble";

function schedule(cb: (deadline?: IdleDeadline) => void): void {
  if ("requestIdleCallback" in globalThis)
    requestIdleCallback(cb, { timeout: 200 });
  else setTimeout(cb, 16);
}

/**
 * A live marbled endpaper (DESIGN.md §6 Marbling). The pattern is built lazily
 * the first time the canvas is on screen; drag combs the ink, click drops a
 * colour. Repaints only while visible.
 */
export function Endpaper({
  width,
  height,
  seed,
  vary = false,
  palette = ENDPAPER_PALETTE,
  ground = ENDPAPER_GROUND,
  className,
}: {
  width: number;
  height: number;
  seed: number;
  vary?: boolean;
  palette?: string[];
  ground?: string;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    let marble: Marble | null = null;
    let unbind: (() => void) | null = null;
    let frame = 0;
    let visible = false;
    let alive = true;
    const loop = () => {
      marble?.render();
      frame = visible ? requestAnimationFrame(loop) : 0;
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      if (visible && !marble) {
        const m = new Marble(cv, width, height, palette, ground);
        marble = m;
        unbind = m.bind();
        // Build the pattern in idle slices so loading stays responsive.
        const steps = m.classicSteps(seed, vary);
        const work = (deadline?: IdleDeadline) => {
          if (!alive) return;
          const until =
            performance.now() +
            (deadline ? Math.max(4, deadline.timeRemaining()) : 8);
          while (performance.now() < until) {
            if (steps.next().done) return;
          }
          schedule(work);
        };
        schedule(work);
      }
      if (visible && !frame) frame = requestAnimationFrame(loop);
    });
    io.observe(cv);
    return () => {
      alive = false;
      io.disconnect();
      cancelAnimationFrame(frame);
      unbind?.();
    };
  }, [width, height, seed, vary, palette, ground]);

  return (
    <canvas
      ref={canvas}
      className={className}
      style={{ touchAction: "none", cursor: "crosshair" }}
      role="img"
      aria-label="Marbled endpaper. Drag to comb the ink, click to drop a colour."
    />
  );
}
