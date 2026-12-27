import Link from "next/link";
import { KoshaLockup } from "@/components/brand/KoshaMark";
import { CommandPalette } from "@/components/chrome/CommandPalette";
import { AccountControl } from "./AccountControl";
import { LibraryName } from "./LibraryName";
import { ScrollCurrentIntoView } from "./ScrollCurrentIntoView";

export const HEADER_H = 57;

/**
 * Member chrome: the same header in every member room; the room below changes. A room with no
 * link of its own here (the book page) marks none as current.
 */
export function MemberHeader({
  current,
  memberName,
}: {
  current:
    | "home"
    | "shelf"
    | "ask"
    | "book"
    | "privacy"
    | "collections"
    | "walk";
  memberName?: string;
}) {
  return (
    <header
      className="sticky top-0 z-50 border-line border-b bg-vellum/90 backdrop-blur-md"
      style={{ height: HEADER_H }}
    >
      <div className="mx-auto flex h-full max-w-[1320px] items-center gap-2 px-[max(5vw,16px)] sm:gap-5">
        <Link href="/" className="shrink-0 text-ink no-underline">
          <KoshaLockup
            markSize={34}
            sub={<LibraryName />}
            subClassName="max-sm:hidden"
            wordClassName="max-sm:sr-only"
          />
          <span className="sr-only">, back to the cover</span>
        </Link>
        <nav
          aria-label="Rooms"
          className="staff-nav flex min-w-0 gap-0 overflow-x-auto text-[15px] sm:gap-1"
        >
          <Link
            href="/home"
            aria-current={current === "home" ? "page" : undefined}
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-2 text-ink sm:px-2.5 no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]"
          >
            Home
          </Link>
          <Link
            href="/shelf"
            aria-current={current === "shelf" ? "page" : undefined}
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-2 text-ink sm:px-2.5 no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]"
          >
            My shelf
          </Link>
          <Link
            href="/collections"
            aria-current={current === "collections" ? "page" : undefined}
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-2 text-ink sm:px-2.5 no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]"
          >
            Collections
          </Link>
          <Link
            href="/walk"
            aria-current={current === "walk" ? "page" : undefined}
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-2 text-ink sm:px-2.5 no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]"
          >
            The stacks
          </Link>
          <Link
            href="/ask"
            aria-current={current === "ask" ? "page" : undefined}
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-2 text-ink sm:px-2.5 no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]"
          >
            Ask Kosha
          </Link>
          <Link
            href="/privacy"
            aria-current={current === "privacy" ? "page" : undefined}
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-2 text-ink sm:px-2.5 no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]"
          >
            Privacy
          </Link>
        </nav>
        <ScrollCurrentIntoView selector=".staff-nav" />
        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
          {memberName && (
            <span className="hidden text-[14px] text-ink-2 sm:inline">
              {memberName}
            </span>
          )}
          <CommandPalette />
          <AccountControl />
        </div>
      </div>
    </header>
  );
}
