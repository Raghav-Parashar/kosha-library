"use client";

import Link from "next/link";
import { type CSSProperties, forwardRef } from "react";
import { bookHref, rememberOpener } from "@/components/book/href";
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

/**
 * Call numbers must fit their label: IBM Plex Mono glyphs are 0.6em wide, the label is the
 * spine width minus 8px, so shrink below the 8.5px default only as much as the longest line needs.
 */
export function labelFontSize(
  spineW: number,
  call: { class: string; cutter: string },
): number {
  const longest = Math.max(call.class.length, call.cutter.length, 1);
  return Math.min(8.5, Math.floor(((spineW - 10) / (longest * 0.6)) * 10) / 10);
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
 * Shelf shows them in words on a tag above the row. With a `workId` and no `onOpen`, the spine
 * is a link to the Book page.
 */
export const BookSpine = forwardRef<HTMLButtonElement, BookSpineProps>(
  function BookSpine({ book, onOpen, height }, ref) {
    const ink = luma(book.cloth) > 0.6 ? "#2a2214" : "#f3e6c4";
    const surname = book.author.split(" ").at(-1) ?? book.author;
    const titleSize =
      book.title.length > 22 ? 12 : book.title.length > 16 ? 13.5 : undefined;
    const size = {
      width: spineWidth(book.title),
      height: height ?? spineHeight(book),
    };
    const label = `${book.title} by ${book.author}, ${book.statusText}`;
    const face = (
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
        <span
          className="spine-label"
          style={{ fontSize: labelFontSize(size.width, book.callNumber) }}
        >
          <i style={{ background: AVAILABILITY_COLOR[book.availability] }} />
          {book.callNumber.class}
          <br />
          {book.callNumber.cutter}
        </span>
      </span>
    );
    // A spine of a known work opens its Book page (a dialog over this room).
    if (!onOpen && book.workId)
      return (
        <Link
          href={bookHref(book.workId)}
          className="spine"
          style={size}
          aria-label={label}
          onClick={(e) => rememberOpener(e.currentTarget)}
        >
          {face}
        </Link>
      );
    // A spine that opens nothing yet is an image with a full name, not a dead button.
    if (!onOpen)
      return (
        <span className="spine" style={size} role="img" aria-label={label}>
          {face}
        </span>
      );
    return (
      <button
        ref={ref}
        type="button"
        className="spine"
        style={size}
        aria-label={label}
        onClick={(e) => onOpen(book, e.currentTarget)}
      >
        {face}
      </button>
    );
  },
);
