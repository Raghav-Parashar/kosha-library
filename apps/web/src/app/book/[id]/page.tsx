import type { Metadata } from "next";
import { type CSSProperties, Suspense } from "react";
import { BookContent } from "@/components/book/BookContent";
import { SpreadSkeleton } from "@/components/book/SpreadSkeleton";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { SHARED } from "@/design/sharing";
import { bookTitle } from "@/server/book-title";

export async function generateMetadata({
  params,
}: PageProps<"/book/[id]">): Promise<Metadata> {
  const book = await bookTitle((await params).id);
  if (!book) return { title: "Book" };
  const description = `${book.title} by ${book.authorLine}: see its copies and place a hold.`;
  return {
    title: book.title,
    description,
    openGraph: { ...SHARED, title: book.title, description },
  };
}

/**
 * The Book page (पुस्तक): the open book on the table. The shell prerenders; the book and the
 * reader's own standing stream in. Signed-out visitors get the page too. No AI on this page.
 * Opened from inside the app, the same book shows as a dialog instead (app/@modal/(.)book/[id]).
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
        <Suspense fallback={<SpreadSkeleton variant="page" />}>
          <BookContent params={params} variant="page" />
        </Suspense>
      </main>
    </Room>
  );
}
