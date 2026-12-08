"use client";

import { type CSSProperties, forwardRef } from "react";
import { MOTION } from "@/design/motion";
import { luma } from "@/design/rooms";
import { AVAILABILITY_COLOR } from "./AvailabilityLabel";
import type { ShelfBook } from "./types";

/** Spine width grows with the title, as in the reference artifact. */
export function spineWidth(title: string): number {
  const { base, perChar, maxExtra } = MOTION.spine.width;
  return Math.round(base + Math.min(maxExtra, title.length * perChar));
}

/** Spine height from page count (205–265px), or a stable guess from the title. */
export function spineHeight(book: Pick<ShelfBook, "title" | "pages">): number {
  if (book.pages)
    return Math.round(
      205 + Math.min(1, Math.max(0, (book.pages - 150) / 450)) * 60,
    );
  let h = 0;
  for (const ch of book.title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 205 + (h % 61);
}

export interface BookSpineProps {
  book: ShelfBook;
  onOpen?: (book: ShelfBook, el: HTMLButtonElement) => void;
  height?: number;
}

/**
 * A book as an object (DESIGN.md §6): bookcloth spine, gilt bands, vertical
 * title, a call-number label with a status dot. Hover or focus pulls it forward
 * (MOTION.spine.tilt). Its full title and status are in its accessible name;
 * Shelf shows them in words on a tag above the row.
 */
export const BookSpine = forwardRef<HTMLButtonElement, BookSpineProps>(
  function BookSpine({ book, onOpen, height }, ref) {
    const ink = luma(book.cloth) > 0.6 ? "#2a2214" : "#f3e6c4";
    const surname = book.author.split(" ").at(-1) ?? book.author;
    const titleSize =
      book.title.length > 22 ? 12 : book.title.length > 16 ? 13.5 : undefined;
    return (
      <button
        ref={ref}
        type="button"
        className="spine"
        style={{
          width: spineWidth(book.title),
          height: height ?? spineHeight(book),
        }}
        aria-label={`${book.title} by ${book.author}, ${book.statusText}`}
        onClick={(e) => onOpen?.(book, e.currentTarget)}
      >
        <span
          className="spine-face cloth"
          style={{ "--c": book.cloth, color: ink } as CSSProperties}
        >
          <i className="spine-band" />
          <span className="spine-title" style={{ fontSize: titleSize }}>
            {book.title}
          </span>
          <span className="spine-author">{surname}</span>
          <i className="spine-band" />
          <span className="spine-label">
            <i style={{ background: AVAILABILITY_COLOR[book.availability] }} />
            {book.callNumber.class}
            <br />
            {book.callNumber.cutter}
          </span>
        </span>
      </button>
    );
  },
);
