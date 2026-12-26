import { readerBand } from "@kosha/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { libraryIdFor } from "@/server/actor";
import { loadBook } from "@/server/book";
import { getServices } from "@/server/services";
import { currentMember } from "@/server/session";
import { BookSpread } from "./BookSpread";

/**
 * The book, loaded for whoever is asking (signed out too). Runtime data (the URL and the session)
 * is read here, so callers wrap this in Suspense, as Cache Components asks. On the full page an
 * unknown id is notFound(); in the dialog it is said inside the dialog.
 */
export async function BookContent({
  params,
  variant,
  titleId,
}: {
  params: Promise<{ id: string }>;
  variant: "page" | "dialog";
  titleId?: string;
}) {
  const { id } = await params;
  const workId = decoded(id);
  const missing = () =>
    variant === "page" ? notFound() : <NotHeld titleId={titleId} />;
  if (workId === null) return missing();

  const me = await currentMember();
  if (me.status === "unavailable")
    return <Closed reason={me.reason} variant={variant} titleId={titleId} />;
  const at =
    me.status === "signed-in"
      ? { services: me.services, libraryId: me.libraryId }
      : await visitorsLibrary();
  if (!at)
    return (
      <Closed
        reason="The library has not been set up. Run pnpm db:seed."
        variant={variant}
        titleId={titleId}
      />
    );

  const data = await loadBook(
    at.services.db,
    at.libraryId,
    me.status === "signed-in" ? me.actor : null,
    workId,
    new Date(),
    at.services.discovery,
  );
  // A young reader hears the same words whether a book is hidden or not held: saying the library
  // doesn't have it could be untrue, and saying it is hidden would point to it.
  if (!data && me.status === "signed-in" && readerBand(me.actor) !== "adult")
    return <NotOnYourShelves variant={variant} titleId={titleId} />;
  if (!data) return missing();
  return <BookSpread variant={variant} data={data} titleId={titleId} />;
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
function Closed({
  reason,
  variant,
  titleId,
}: {
  reason: string;
  variant: "page" | "dialog";
  titleId?: string;
}) {
  const H = variant === "page" ? "h1" : "h2";
  return (
    <div className="book-message">
      <H id={titleId} className="text-[40px]">
        The reading room is closed
      </H>
      <p>{reason}</p>
    </div>
  );
}

function NotOnYourShelves({
  variant,
  titleId,
}: {
  variant: "page" | "dialog";
  titleId?: string;
}) {
  const H = variant === "page" ? "h1" : "h2";
  return (
    <div className="book-message">
      <H id={titleId} className="text-[36px]">
        That book isn’t on your shelves.
      </H>
      <p>
        A librarian at the desk can help, or{" "}
        <Link href="/ask" className="text-teal-2 underline underline-offset-4">
          ask Kosha
        </Link>{" "}
        for something like it.
      </p>
    </div>
  );
}

/** The dialog's not-found: the same words as the full page's. */
function NotHeld({ titleId }: { titleId?: string }) {
  return (
    <div className="book-message">
      <h2 id={titleId} className="text-[36px]">
        This library doesn't hold that book.
      </h2>
      <p>
        <Link href="/ask" className="text-teal-2 underline underline-offset-4">
          Ask at the enquiry desk
        </Link>{" "}
        for something like it.
      </p>
    </div>
  );
}
