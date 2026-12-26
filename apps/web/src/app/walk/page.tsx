import { readerBand } from "@kosha/core";
import type { Metadata } from "next";
import { type CSSProperties, Suspense } from "react";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { WalkView } from "@/components/walk/WalkView";
import { libraryIdFor } from "@/server/actor";
import { getServices } from "@/server/services";
import { currentMember } from "@/server/session";
import { loadStacks } from "@/server/stacks";

export const metadata: Metadata = { title: "Walk the shelves" };

type SearchParams = Promise<{ q?: string | string[] }>;

/** Walk the shelves (गलियारा): the stacks. Open to every visitor; a young reader sees the books marked for them. */
export default function WalkPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Room
      id="walk"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <MemberHeader current="walk" />
      <main className="relative">
        <Suspense
          fallback={
            <div aria-busy="true" className="walk-stage">
              <p className="walk-wait">Finding the light switch…</p>
            </div>
          }
        >
          <WalkContent searchParams={searchParams} />
        </Suspense>
      </main>
    </Room>
  );
}

async function WalkContent({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const r = getServices();
  const libraryId = r.ok
    ? await libraryIdFor(r.services.db, r.services.config.librarySlug)
    : null;
  if (!r.ok || !libraryId)
    return (
      <div className="walk-list">
        <h1 className="walk-title">Walk the shelves</h1>
        <p>
          {r.ok
            ? "The library has not been set up. Run pnpm db:seed."
            : r.reason}
        </p>
      </div>
    );
  const me = await currentMember();
  const age = readerBand(me.status === "signed-in" ? me.actor : null);
  return (
    <WalkView
      books={await loadStacks(r.services.db, libraryId, age)}
      initialQuery={typeof sp.q === "string" ? sp.q.trim().slice(0, 200) : ""}
    />
  );
}
