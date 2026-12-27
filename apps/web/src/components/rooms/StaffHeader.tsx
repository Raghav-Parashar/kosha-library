import Link from "next/link";
import { KoshaLockup } from "@/components/brand/KoshaMark";
import { CommandPalette } from "@/components/chrome/CommandPalette";
import { AccountControl } from "./AccountControl";
import { LibraryName } from "./LibraryName";
import { HEADER_H } from "./MemberHeader";
import { ScrollCurrentIntoView } from "./ScrollCurrentIntoView";

/**
 * Librarian chrome: the staff rooms behind the desk. Only rooms that exist are linked; the rest
 * of the desk (catalogue, members, holds, fines, reports, settings) joins as it is built.
 */
export function StaffHeader({
  current,
}: {
  current:
    | "desk"
    | "circulation"
    | "drafts"
    | "scan"
    | "holds"
    | "fines"
    | "members"
    | "reports"
    | "policies";
}) {
  const link =
    "inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-2 text-ink sm:px-2.5 no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]";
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
          aria-label="Desk rooms"
          className="staff-nav flex min-w-0 gap-0 overflow-x-auto text-[15px] sm:gap-1"
        >
          <Link
            href="/desk"
            aria-current={current === "desk" ? "page" : undefined}
            className={link}
          >
            Desk
          </Link>
          <Link
            href="/desk/circulation"
            aria-current={current === "circulation" ? "page" : undefined}
            className={link}
          >
            Circulation
          </Link>
          <Link
            href="/desk/drafts"
            aria-current={current === "drafts" ? "page" : undefined}
            className={link}
          >
            Catalogue
          </Link>
          <Link
            href="/desk/scan"
            aria-current={current === "scan" ? "page" : undefined}
            className={link}
          >
            Scan
          </Link>
          <Link
            href="/desk/holds"
            aria-current={current === "holds" ? "page" : undefined}
            className={link}
          >
            Holds
          </Link>
          <Link
            href="/desk/fines"
            aria-current={current === "fines" ? "page" : undefined}
            className={link}
          >
            Fines
          </Link>
          <Link
            href="/desk/members"
            aria-current={current === "members" ? "page" : undefined}
            className={link}
          >
            Members
          </Link>
          <Link
            href="/desk/reports"
            aria-current={current === "reports" ? "page" : undefined}
            className={link}
          >
            Reports
          </Link>
          <Link
            href="/desk/policies"
            aria-current={current === "policies" ? "page" : undefined}
            className={link}
          >
            Policies
          </Link>
          <Link href="/ask" className={link}>
            Ask Kosha
          </Link>
        </nav>
        <ScrollCurrentIntoView selector=".staff-nav" />
        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
          <CommandPalette staff />
          <AccountControl />
        </div>
      </div>
    </header>
  );
}
