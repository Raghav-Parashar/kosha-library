import type { Metadata } from "next";
import { type CSSProperties, Suspense } from "react";
import { CollectionsView } from "@/components/collections/CollectionsView";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { libraryIdFor } from "@/server/actor";
import { loadCollections } from "@/server/collections";
import { getServices } from "@/server/services";

export const metadata: Metadata = { title: "Collections" };

/** Collections (संग्रह): the display table. Open to every visitor; no reader's data is used. */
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
  );
  return <CollectionsView data={data} />;
}
