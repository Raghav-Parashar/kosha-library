"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useRef } from "react";
import { bookHref, rememberOpener } from "@/components/book/href";
import { AvailabilityLabel } from "@/components/books/AvailabilityLabel";
import { clothFor, statusOf } from "@/components/books/fromEdition";
import { prefersReducedMotion } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { luma } from "@/design/rooms";
import type { CollectionsData } from "@/server/collections";

const TENT_TILT = [-1.5, 1.5];

/**
 * Collections (DESIGN.md §4, "The display table"): books stand face-out on green baize, each with
 * a folded tent card a librarian wrote. They stand up one by one on entry; on hover a book tilts
 * back to show its cover; the table pans sideways when there are more books than fit. A book opens
 * its page (the spine-to-cover dialog). Availability is the real count.
 */
export function CollectionsView({ data }: { data: CollectionsData }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const S = MOTION.enter.standup;
    let d = MOTION.enter.start;
    for (const node of root.current?.querySelectorAll<HTMLElement>(
      "[data-standup]",
    ) ?? []) {
      node.animate(
        [
          { transform: `rotateX(${S.rotateX}deg)`, opacity: 0 },
          { transform: "rotateX(0deg)", opacity: 1 },
        ],
        { duration: S.duration, easing: S.ease, delay: d, fill: "backwards" },
      );
      d += S.step;
    }
  }, []);

  if (!data.available)
    return (
      <div className="display">
        <h1 className="display-title">Collections</h1>
        <p className="display-blurb">
          The display tables aren’t available right now. The catalogue and the
          desk still work.
        </p>
      </div>
    );

  return (
    <div ref={root} className="display">
      <h1 className="display-title">Collections</h1>
      {data.collections.length === 0 && (
        <p className="display-blurb">No display tables yet.</p>
      )}
      {data.collections.map((c) => (
        <section
          key={c.slug}
          className="display-table"
          aria-labelledby={`col-${c.slug}`}
        >
          <h2 id={`col-${c.slug}`} className="display-h">
            {c.title}
          </h2>
          {c.description && <p className="display-blurb">{c.description}</p>}
          <ul
            className="display-row"
            aria-label={`${c.title}: ${c.books.length} books`}
          >
            {c.books.map((b, i) => {
              const s = statusOf(b.availability);
              const cloth = clothFor(b.workId);
              const ink = luma(cloth) > 0.6 ? "#2a2214" : "#f3e6c4";
              return (
                <li key={b.workId} className="display-book" data-standup>
                  <Link
                    href={bookHref(b.workId)}
                    onClick={(e) => rememberOpener(e.currentTarget)}
                    className="display-cover cloth"
                    style={{ "--c": cloth, color: ink } as CSSProperties}
                    aria-label={`${b.title} by ${b.authorLine}, ${s.statusText}${b.note ? `. ${b.note}` : ""}`}
                  >
                    <span className="display-cover-title">{b.title}</span>
                    <span className="display-cover-author">{b.authorLine}</span>
                  </Link>
                  {b.note && (
                    <p
                      className="tent-card"
                      style={
                        { "--tilt": `${TENT_TILT[i % 2]}deg` } as CSSProperties
                      }
                      aria-hidden="true"
                    >
                      {b.note}
                    </p>
                  )}
                  <AvailabilityLabel
                    availability={s.availability}
                    className="display-status"
                  >
                    {s.statusText}
                  </AvailabilityLabel>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
