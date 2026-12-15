"use client";

import { finished, prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";

/**
 * Spine to cover (motion catalogue "Spine → cover"): a `.cloth` ghost in the book's colour flies
 * from the spine's rect to the cover's, swinging from rotateY(70deg) to the cover's rest of
 * rotateY(-14deg) over 620 ms with `arrive`. The caller keeps the real cover hidden until this
 * resolves. Call it only after the dialog panel has settled: the artifact measured the cover on
 * the next frame, while the panel was still rising, so its ghost landed 30px low.
 */
export async function flyGhost(from: DOMRect, cover: HTMLElement) {
  if (prefersReducedMotion()) return;
  const S = MOTION.spineToCover;
  // Measure the cover's own box, not its rotated outline.
  const rest = cover.style.transform;
  cover.style.transform = "none";
  const to = cover.getBoundingClientRect();
  cover.style.transform = rest;

  const ghost = document.createElement("div");
  ghost.className = "cloth book-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.setProperty(
    "--c",
    getComputedStyle(cover).getPropertyValue("--c").trim(),
  );
  document.body.append(ghost);
  const box = (r: DOMRect) => ({
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
  });
  const anim = ghost.animate(
    [
      {
        ...box(from),
        transform: `perspective(${S.perspective}px) rotateY(${S.fromRotateY}deg)`,
      },
      {
        ...box(to),
        transform: `perspective(${S.perspective}px) rotateY(${S.toRotateY}deg)`,
      },
    ],
    { duration: S.duration, easing: S.ease, fill: "forwards" },
  );
  await finished(anim);
  ghost.remove();
}

/** The cover inside `root`, waiting up to `ms` for it to stream in. */
export function coverIn(root: HTMLElement, ms: number) {
  const find = () =>
    root.querySelector<HTMLElement>(".book-cover[data-cover-for]");
  return new Promise<HTMLElement | null>((resolve) => {
    const now = find();
    if (now) return resolve(now);
    const obs = new MutationObserver(() => {
      const el = find();
      if (el) {
        obs.disconnect();
        clearTimeout(t);
        resolve(el);
      }
    });
    const t = setTimeout(() => {
      obs.disconnect();
      resolve(null);
    }, ms);
    obs.observe(root, { childList: true, subtree: true });
  });
}
