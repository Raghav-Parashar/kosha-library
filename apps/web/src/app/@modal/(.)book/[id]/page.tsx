import { Suspense } from "react";
import { BookContent } from "@/components/book/BookContent";
import { BookDialog } from "@/components/book/BookDialog";
import { SpreadSkeleton } from "@/components/book/SpreadSkeleton";
import { Room } from "@/components/rooms/Room";

const TITLE_ID = "book-dialog-title";

/**
 * /book/<id> opened from inside the app: the same book, as a dialog over the room it was opened
 * from. The dialog opens at once; the book streams into it. Reloading gives the full page.
 */
export default function BookModal({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <BookDialog titleId={TITLE_ID}>
      <Room id="book">
        <Suspense
          fallback={<SpreadSkeleton variant="dialog" titleId={TITLE_ID} />}
        >
          <BookContent params={params} variant="dialog" titleId={TITLE_ID} />
        </Suspense>
      </Room>
    </BookDialog>
  );
}
