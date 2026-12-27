import { listHolds } from "@kosha/core";
import type { Metadata } from "next";
import { type CSSProperties, Suspense } from "react";
import { EnquiryDesk } from "@/components/ask/EnquiryDesk";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { visitedLibraryCard } from "@/server/library";
import { currentMember } from "@/server/session";

export const metadata: Metadata = { title: "Ask Kosha" };

type SearchParams = Promise<{ q?: string | string[] }>;

/**
 * Search and Ask Kosha (पूछिए): the enquiry desk. The shell prerenders; the URL's query and the
 * member's pocket stream in. No AI runs on first view (spec §5).
 */
export default function AskPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Room
      id="search"
      phone="p-ask"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <MemberHeader current="ask" />
      <main className="mx-auto max-w-[1320px] px-[max(5vw,16px)] py-[clamp(28px,5vw,64px)] max-sm:pt-4">
        <div className="mb-3 flex max-sm:hidden items-baseline gap-2.5 font-mono text-[13px] text-room-text-2">
          search and ask{" "}
          <b className="deva font-normal text-[18px] text-room-text">पूछिए</b>
          <span
            aria-hidden="true"
            className="h-0.5 w-[46px] self-center bg-gilt"
          />
        </div>
        <h1 className="mb-6 font-display text-[clamp(36px,5vw,60px)] text-room-text leading-[1.06] max-sm:mb-2 max-sm:text-[26px]">
          <span className="max-sm:hidden">The enquiry desk</span>
          <span className="sm:hidden">Ask Kosha</span>
        </h1>
        <Suspense fallback={<DeskSkeleton />}>
          <AskContent searchParams={searchParams} />
        </Suspense>
      </main>
    </Room>
  );
}

/** Runtime data (the URL and the session) is read here, inside Suspense, as Cache Components asks. */
async function AskContent({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const initialQuery = typeof sp.q === "string" ? sp.q.slice(0, 200) : "";
  const me = await currentMember();
  const signedIn = me.status === "signed-in";
  const initialPocket = signedIn
    ? // The actor's own holds: staff would otherwise count the whole library's.
      (
        await listHolds(me.services.db, me.actor, {
          memberId: me.actor.memberId,
          status: "open",
          limit: 50,
        })
      ).items.length
    : 0;
  return (
    <EnquiryDesk
      initialQuery={initialQuery}
      signedIn={signedIn}
      demoSignIn={signedIn || ((await visitedLibraryCard())?.isDemo ?? true)}
      initialPocket={initialPocket}
    />
  );
}

/** Shaped like the room: a drawer of cards and the librarian's sheet. */
function DeskSkeleton() {
  return (
    <div aria-busy="true" className="desk">
      <span className="sr-only">Opening the card drawer</span>
      <div className="desk-drawer h-[520px]" />
      <div className="librarian desk-sheet" />
    </div>
  );
}
