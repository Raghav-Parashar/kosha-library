import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { BookSpread } from "@/components/book/BookSpread";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { libraryIdFor } from "@/server/actor";
import { loadBook } from "@/server/book";
import { getServices } from "@/server/services";
import { currentMember } from "@/server/session";

export const metadata: Metadata = { title: "Book" };

/**
 * The Book page (पुस्तक): the open book on the table. The shell prerenders; the book and the
 * reader's own standing stream in. Signed-out visitors get the page too. No AI on this page.
 */
export default function BookPage({ params }: PageProps<"/book/[id]">) {
  return (
    <Room
      id="book"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <MemberHeader current="book" />
      <main className="px-[max(3vw,12px)] py-8">
        <Suspense fallback={<SpreadSkeleton />}>
          <BookContent params={params} />
        </Suspense>
      </main>
    </Room>
  );
}

/** Runtime data (the URL and the session) is read here, inside Suspense, as Cache Components asks. */
async function BookContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const workId = decoded(id);
  if (workId === null) notFound();

  const me = await currentMember();
  if (me.status === "unavailable") return <Closed reason={me.reason} />;
  const at =
    me.status === "signed-in"
      ? { services: me.services, libraryId: me.libraryId }
      : await visitorsLibrary();
  if (!at)
    return (
      <Closed reason="The library has not been set up. Run pnpm db:seed." />
    );

  const data = await loadBook(
    at.services.db,
    at.libraryId,
    me.status === "signed-in" ? me.actor : null,
    workId,
    new Date(),
    at.services.discovery,
  );
  if (!data) notFound();
  return (
    <BookSpread variant="page" data={data} actions={<div data-actions />} />
  );
}

/** A signed-out visitor reads the same library; currentMember has already checked it is there. */
async function visitorsLibrary() {
  const r = getServices();
  if (!r.ok) return null;
  const libraryId = await libraryIdFor(
    r.services.db,
    r.services.config.librarySlug,
  );
  return libraryId ? { services: r.services, libraryId } : null;
}

/** The id as the catalogue knows it; a malformed escape is no book at all. */
function decoded(id: string): string | null {
  try {
    return decodeURIComponent(id);
  } catch {
    return null;
  }
}

/** Home's "closed" message, in this room. */
function Closed({ reason }: { reason: string }) {
  return (
    <div className="mx-auto max-w-[720px] px-6 py-24">
      <h1 className="text-[40px]">The reading room is closed</h1>
      <p>{reason}</p>
    </div>
  );
}

/** Shaped like the spread: a cover block and lines on the left page, lines on the right. */
function SpreadSkeleton() {
  return (
    <div
      aria-busy="true"
      className="book-spread book-skeleton"
      data-variant="page"
    >
      <span className="sr-only">Opening the book</span>
      <div className="book-page-left">
        <div className="book-top">
          <div className="book-cover-stage">
            <div className="book-cover sk" style={{ transform: "none" }} />
          </div>
          <div className="book-details">
            <div className="sk h-10 w-[90%]" />
            <div className="sk mt-3 h-4 w-[70%]" />
            <div className="sk mt-5 h-3.5 w-[45%]" />
            <div className="sk mt-2 h-3.5 w-[60%]" />
            <div className="sk mt-5 h-6 w-[50%]" />
          </div>
        </div>
      </div>
      <div className="book-page-right">
        <div className="sk h-6 w-[30%]" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="sk mt-4 h-4 w-full" />
        ))}
        <div className="sk mt-8 h-6 w-[40%]" />
        {[80, 62, 45].map((w) => (
          <div
            key={w}
            className="sk mt-3 h-3 rounded-[2px]"
            style={{ width: `${w}%` }}
          />
        ))}
      </div>
    </div>
  );
}
