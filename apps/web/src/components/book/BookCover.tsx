"use client";

import { type CSSProperties, useEffect, useRef } from "react";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { luma } from "@/design/rooms";

/**
 * The book's cover on the left page (artifact `.bp .bcover`): bookcloth in the book's colour,
 * resting at rotateY(-14deg). It follows the cursor over the left page by up to ±4°; it stays
 * still under reduced motion and on touch. The title it shows is the h1/h2 beside it, so the
 * cover itself is hidden from assistive tech.
 */
export function BookCover({
  title,
  author,
  cloth,
  workId,
}: {
  title: string;
  author: string;
  cloth: string;
  workId: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ink = luma(cloth) > 0.6 ? "#2a2214" : "#f3e6c4";

  useEffect(() => {
    const cover = ref.current;
    const page = cover?.closest<HTMLElement>(".book-page-left");
    if (!cover || !page) return;
    if (prefersReducedMotion() || matchMedia("(hover: none)").matches) return;
    const { toRotateY, coverTiltMax } = MOTION.spineToCover;
    const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = page.getBoundingClientRect();
      const dx = clamp1((e.clientX - r.left - r.width / 2) / (r.width / 2));
      const dy = clamp1((e.clientY - r.top - r.height / 2) / (r.height / 2));
      cover.style.transform = `rotateY(${toRotateY + dx * coverTiltMax}deg) rotateX(${-dy * coverTiltMax}deg)`;
    };
    const leave = () => {
      cover.style.transform = "";
    };
    page.addEventListener("pointermove", move);
    page.addEventListener("pointerleave", leave);
    return () => {
      page.removeEventListener("pointermove", move);
      page.removeEventListener("pointerleave", leave);
      leave();
    };
  }, []);

  return (
    <div className="book-cover-stage">
      <div
        ref={ref}
        aria-hidden="true"
        className="book-cover cloth"
        data-cover-for={workId}
        style={{ "--c": cloth, color: ink } as CSSProperties}
      >
        <span className="book-cover-title">{title}</span>
        <span className="book-cover-author">{author}</span>
      </div>
    </div>
  );
}
