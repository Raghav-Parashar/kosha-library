import type { BookCard } from "@kosha/ai";
import Link from "next/link";
import { bookHref, rememberOpener } from "@/components/book/href";
import { AvailabilityLabel } from "@/components/books/AvailabilityLabel";
import { clothFor, statusOf } from "@/components/books/fromEdition";

/** A small bookcloth cover (artifact COVER at 54×76): no cover art is needed or invented. */
function MiniCover({ card }: { card: BookCard }) {
  return (
    <div
      aria-hidden="true"
      className="flex h-[76px] w-[54px] flex-none flex-col justify-between rounded-[2px_6px_6px_2px] pt-2.5 pr-2 pb-2 pl-3.5 text-[#f3e6c4]"
      style={{
        backgroundColor: clothFor(card.workId),
        backgroundImage:
          "repeating-linear-gradient(90deg,rgba(0,0,0,.08) 0 1px,transparent 1px 3px)",
        boxShadow:
          "inset 7px 0 0 rgba(0,0,0,.22),0 12px 18px -10px rgba(0,0,0,.6)",
      }}
    >
      <span className="line-clamp-4 font-display text-[9px] leading-[1.05]">
        {card.title}
      </span>
    </div>
  );
}

/**
 * A catalogue card (DESIGN.md §4, enquiry desk): call number, true availability, status in words.
 * The card opens the book; "Ask about this book" is a small button beside it, not inside the link.
 */
export function CatalogueCard({
  card,
  onAsk,
}: {
  card: BookCard;
  onAsk: (card: BookCard) => void;
}) {
  const status = statusOf(card.availability);
  return (
    <div className="catalogue-card">
      <Link
        href={bookHref(card.workId)}
        className="catalogue-card-link"
        onClick={(e) => rememberOpener(e.currentTarget)}
        aria-label={`${card.title} by ${card.authorLine}${card.callNumber ? `, ${card.callNumber}` : ""}. ${status.statusText}. Open the book.`}
      >
        <MiniCover card={card} />
        <span className="block min-w-0">
          <span className="block font-display text-[20px] text-ink leading-[1.2]">
            {card.title}
          </span>
          <span className="block text-[13px] text-ink-2">
            {card.authorLine}
            {card.callNumber && (
              <>
                {" · "}
                <span className="font-mono">{card.callNumber}</span>
              </>
            )}
          </span>
          <span className="mt-1 block">
            <AvailabilityLabel availability={status.availability}>
              {status.statusText}
            </AvailabilityLabel>
          </span>
        </span>
      </Link>
      <button
        type="button"
        className="catalogue-card-ask"
        onClick={() => onAsk(card)}
        aria-label={`Ask about this book: ${card.title}`}
      >
        Ask about this book
      </button>
    </div>
  );
}
