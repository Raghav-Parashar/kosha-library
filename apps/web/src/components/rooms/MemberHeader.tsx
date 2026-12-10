import Link from "next/link";
import { KoshaLockup } from "@/components/brand/KoshaMark";
import { SignOutButton } from "./SignOutButton";

export const HEADER_H = 57;

/** Member chrome: the same header in every member room; the room below changes. */
export function MemberHeader({
  current,
  memberName,
}: {
  current: "home" | "ask";
  memberName?: string;
}) {
  return (
    <header
      className="sticky top-0 z-50 border-line border-b bg-vellum/90 backdrop-blur-md"
      style={{ height: HEADER_H }}
    >
      <div className="mx-auto flex h-full max-w-[1320px] items-center gap-5 px-[max(5vw,16px)]">
        <Link
          href="/"
          className="text-ink no-underline"
          aria-label="Kosha Library, back to the cover"
        >
          <KoshaLockup markSize={34} sub="Central Library" />
        </Link>
        <nav aria-label="Rooms" className="flex gap-1 text-[15px]">
          <Link
            href="/home"
            aria-current={current === "home" ? "page" : undefined}
            className="rounded-md px-2.5 py-1.5 text-ink no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]"
          >
            Home
          </Link>
          <Link
            href="/ask"
            aria-current={current === "ask" ? "page" : undefined}
            className="rounded-md px-2.5 py-1.5 text-ink no-underline aria-[current=page]:shadow-[inset_0_-2px_0_var(--marigold)]"
          >
            Ask Kosha
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {memberName && (
            <span className="hidden text-[14px] text-ink-2 sm:inline">
              {memberName}
            </span>
          )}
          <SignOutButton />
        </div>
      </div>
    </header>
  );
}
