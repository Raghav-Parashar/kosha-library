import { AgeBandField } from "@/components/books/AgeBandField";
import { AvailabilityLabel } from "@/components/books/AvailabilityLabel";
import { SUITS } from "@/components/books/ageBands";
import { statusOf } from "@/components/books/fromEdition";
import { MOTION } from "@/design/motion";
import { BookCover } from "./BookCover";
import { BookLive } from "./BookLive";
import { copyStatus } from "./format";
import type { BookData } from "./types";

/** Subjects from discovery can run to dozens of headings; the page shows the first few. */
const MAX_SUBJECTS = 8;

/**
 * The open book (DESIGN.md §4 Book page, artifact MK.book): two paper pages. The left page holds
 * the cover and the details and stays put; the right page holds copies, editions, the holds queue
 * and the actions, and scrolls. On phones it is one column and the whole page scrolls.
 *
 * `variant="page"` titles the spread with an h1; `"dialog"` with an h2 whose id (`titleId`) the
 * dialog uses as its label. The queue and your actions are live (`BookLive`): a hold you place
 * adds your bar to the queue.
 */
export function BookSpread({
  data,
  variant,
  titleId = "book-title",
}: {
  data: BookData;
  variant: "page" | "dialog";
  titleId?: string;
}) {
  const Title = variant === "page" ? "h1" : "h2";
  const ids = {
    copies: `${titleId}-copies`,
    editions: `${titleId}-editions`,
    queue: `${titleId}-queue`,
  };
  const status = statusOf(data.availability);
  const by = [
    data.authorLine || "Unknown author",
    data.publisher,
    data.year,
  ].filter((x) => x !== null && x !== "");
  const isDemo =
    data.queue.positions.some((p) => p.isDemo) ||
    (data.waitForNewHold?.isDemo ?? false);
  const subjects = data.discovery?.subjects.slice(0, MAX_SUBJECTS) ?? [];
  const description = data.discovery?.description?.trim() || null;
  // The bars wait for the page to arrive, or for the dialog panel to settle.
  const growDelay =
    variant === "page"
      ? MOTION.enter.grow.extraDelay
      : MOTION.spineToCover.panel.transformMs;

  return (
    <article
      className="book-spread"
      data-variant={variant}
      aria-labelledby={titleId}
    >
      <section
        className="book-page-left"
        aria-label="About the book"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a long description scrolls this page on its own, so it takes focus for keyboard scrolling (WCAG 2.1.1).
        tabIndex={0}
      >
        <div className="book-top">
          <BookCover
            title={data.title}
            author={data.authorLine}
            cloth={data.cloth}
            workId={data.workId}
          />
          <div className="book-details">
            <Title id={titleId} className="book-title">
              {data.title}
            </Title>
            <p className="by">{by.join(" · ")}</p>
            {(data.callNumber || data.isbn13) && (
              <p className="book-ids">
                {data.callNumber && <span>{data.callNumber}</span>}
                {data.isbn13 && <span>ISBN {data.isbn13}</span>}
              </p>
            )}
            <AvailabilityLabel availability={status.availability}>
              {status.statusText}
            </AvailabilityLabel>
          </div>
        </div>
        {subjects.length > 0 && (
          // An AI-estimated subject would carry the `.check` tag; discovery has no such flag yet.
          <p className="book-subjects">
            <span className="book-label">Subjects</span> {subjects.join(" · ")}
          </p>
        )}
        {description && (
          <>
            <p className="book-description">{description}</p>
            <p className="book-note">Description from Open Library</p>
          </>
        )}
        {data.staff && (
          <AgeBandField
            key={data.now}
            label="Suits"
            options={SUITS}
            value={data.staff.ageBand ?? ""}
            url={`/api/v1/works/${encodeURIComponent(data.workId)}/age-band`}
            note="Only staff see this. Children’s and teens’ accounts see only books marked for them."
          />
        )}
      </section>

      <section
        className="book-page-right"
        aria-label="Copies and holds"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the right page scrolls on its own, so it takes focus for keyboard scrolling (WCAG 2.1.1).
        tabIndex={0}
      >
        <h3 id={ids.copies} className="book-h">
          Copies
        </h3>
        {data.copies.length === 0 ? (
          <p className="book-note">No copies to lend.</p>
        ) : (
          <table className="cp" aria-labelledby={ids.copies}>
            <thead>
              <tr>
                <th scope="col">Copy</th>
                <th scope="col">Where</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.copies.map((c) => {
                const s = copyStatus(c);
                return (
                  <tr key={c.accessionNo}>
                    <td>{c.accessionNo}</td>
                    <td>{c.shelf}</td>
                    <td>
                      <span className="cp-status" data-tone={s.tone}>
                        <i aria-hidden="true" />
                        {s.text}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {data.editions.length > 1 && (
          <>
            <h3 id={ids.editions} className="book-h">
              Editions
            </h3>
            <ul className="ed" aria-labelledby={ids.editions}>
              {data.editions.map((e) => (
                <li key={e.id}>
                  <span>
                    {[e.year, e.publisher]
                      .filter((x) => x !== null)
                      .join(" · ") || "Edition"}
                    {e.isbn13 && (
                      <span className="ed-isbn"> · ISBN {e.isbn13}</span>
                    )}
                  </span>
                  <span className="ed-count">
                    {e.copies} {e.copies === 1 ? "copy" : "copies"} ·{" "}
                    {e.available > 0
                      ? `${e.available} on shelf`
                      : "none on shelf"}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        <h3 id={ids.queue} className="book-h">
          Holds queue{" "}
          <span className="q-note">
            predicted wait ({isDemo ? "demo estimate" : "estimate"})
          </span>
        </h3>
        <BookLive
          // A dialog kept hidden by Next keeps its state: fresh data starts afresh.
          key={data.now}
          data={data}
          isDemo={isDemo}
          growDelay={growDelay}
        />
      </section>
    </article>
  );
}
