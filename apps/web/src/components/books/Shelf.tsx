"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { AvailabilityLabel } from "./AvailabilityLabel";
import { BookSpine } from "./BookSpine";
import type { ShelfBook } from "./types";

/**
 * A row of spines on an oak plank. Scroll speed leans the row like books on a
 * moving trolley: each book springs a little later than the one before
 * (MOTION.lean, ported from the reference artifact). The book being pulled
 * (hover or focus) is named, with its status in words, on a tag above the row.
 */
export function Shelf({
  books,
  onOpen,
  label,
  legend = true,
}: {
  books: ShelfBook[];
  onOpen?: (book: ShelfBook, el: HTMLButtonElement) => void;
  label: string;
  legend?: boolean;
}) {
  const caseRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const leans = useRef<(HTMLElement | null)[]>([]);
  const [active, setActive] = useState<number | null>(null);

  // Trolley lean.
  useEffect(() => {
    const L = MOTION.lean;
    const angles = books.map(() => 0);
    let lastY = scrollY;
    let lastT = performance.now();
    let v = 0;
    let frame = 0;
    const loop = (t: number) => {
      const dt = Math.max(L.minDt, t - lastT);
      v += (((scrollY - lastY) / dt) * 1000 - v) * L.velocitySmoothing;
      lastY = scrollY;
      lastT = t;
      const target = prefersReducedMotion()
        ? 0
        : Math.max(-L.maxDeg, Math.min(L.maxDeg, -v / L.divisor));
      leans.current.forEach((el, i) => {
        if (!el) return;
        const follow = Math.max(0.02, L.follow - i * L.followDecay);
        const prev = angles[i] ?? 0;
        const next = prev + (target * (1 + i * L.staggerGain) - prev) * follow;
        angles[i] = next;
        el.style.transform = `rotate(${next.toFixed(2)}deg)`;
      });
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [books]);

  // Place the tag over the active spine, clamped inside the shelf.
  useLayoutEffect(() => {
    const box = caseRef.current;
    const tag = tagRef.current;
    const spine = active === null ? null : leans.current[active];
    if (!box || !tag || !spine) return;
    const b = box.getBoundingClientRect();
    const s = spine.getBoundingClientRect();
    const left = s.left + s.width / 2 - b.left - tag.offsetWidth / 2;
    tag.style.left = `${Math.max(0, Math.min(b.width - tag.offsetWidth, left))}px`;
  }, [active]);

  const book = active === null ? null : books[active];

  return (
    <div ref={caseRef} className="shelf-case">
      <div
        ref={tagRef}
        className="shelf-tag"
        data-on={book ? "" : undefined}
        aria-hidden="true"
      >
        {book && (
          <>
            <span className="block font-display text-[#1c1a17] text-[15px] leading-tight">
              {book.title}
            </span>
            <AvailabilityLabel
              availability={book.availability}
              className="mt-1"
            >
              {book.statusText}
            </AvailabilityLabel>
          </>
        )}
      </div>
      <ul className="shelf-row" aria-label={label}>
        {books.map((b, i) => (
          <li
            key={b.id}
            className="spine-lean"
            ref={(el) => {
              leans.current[i] = el;
            }}
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive((cur) => (cur === i ? null : cur))}
            onFocus={() => setActive(i)}
            onBlur={() => setActive((cur) => (cur === i ? null : cur))}
          >
            <BookSpine book={b} onOpen={onOpen} />
          </li>
        ))}
      </ul>
      <div className="shelf-plank" />
      {legend && (
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[#4a443c] text-[13px]">
          <span>
            <b className="text-on-shelf">●</b> on shelf
          </span>
          <span>
            <b className="text-waitlist">●</b> waitlist
          </span>
          <span>
            <b className="text-madder">●</b> overdue
          </span>
          <span>
            <b className="text-[#5c554b]">●</b> not held
          </span>
        </p>
      )}
    </div>
  );
}
