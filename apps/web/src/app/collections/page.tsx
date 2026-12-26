import { readerBand } from "@kosha/core";
import type { Metadata } from "next";
import { type CSSProperties, Suspense } from "react";
import { CollectionsView } from "@/components/collections/CollectionsView";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { libraryIdFor } from "@/server/actor";
import { loadCollections } from "@/server/collections";
import { getServices } from "@/server/services";
import { currentMember } from "@/server/session";

export const metadata: Metadata = { title: "Collections" };

/** Collections (संग्रह): the display table. Open to every visitor; a young reader sees the books marked for them. */
export default function CollectionsPage() {
  return (
    <Room
      id="collections"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <MemberHeader current="collections" />
      <main className="relative">
        <Suspense fallback={<div aria-busy="true" className="display" />}>
          <CollectionsContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function CollectionsContent() {
  // First, because it waits for a real request: read any later, the page is prerendered without the
  // library's settings and everyone is served that one frozen copy.
  const me = await currentMember();
  const r = getServices();
  if (!r.ok)
    return (
      <div className="display">
        <h1 className="display-title">Collections</h1>
        <p className="display-blurb">{r.reason}</p>
      </div>
    );
  const libraryId = await libraryIdFor(
    r.services.db,
    r.services.config.librarySlug,
  );
  if (!libraryId)
    return (
      <div className="display">
        <h1 className="display-title">Collections</h1>
        <p className="display-blurb">
          The library has not been set up. Run pnpm db:seed.
        </p>
      </div>
    );
  const data = await loadCollections(
    r.services.db,
    r.services.discovery,
    libraryId,
    readerBand(me.status === "signed-in" ? me.actor : null),
  );
  return <CollectionsView data={data} />;
}
