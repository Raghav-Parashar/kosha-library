import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { ShelfView } from "@/components/shelf/ShelfView";
import { currentMember, wayIn } from "@/server/session";
import { loadShelf } from "@/server/shelf";

export const metadata: Metadata = { title: "My shelf" };

/** My shelf (मेरी अलमारी): card pockets. The shell prerenders; the member's pockets stream in. */
export default function ShelfPage() {
  return (
    <Room
      id="myshelf"
      phone="p-shelf"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <MemberHeader current="shelf" />
      <main className="relative">
        <Suspense fallback={<ShelfSkeleton />}>
          <ShelfContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function ShelfContent() {
  const me = await currentMember();
  if (me.status === "signed-out") redirect(await wayIn());
  if (me.status === "unavailable") {
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24">
        <h1 className="text-[40px]">The reading room is closed</h1>
        <p>{me.reason}</p>
      </div>
    );
  }
  const data = await loadShelf(me.services.db, me.actor, me.member.displayName);
  return <ShelfView data={data} />;
}

/** Shaped like the room: a heading and a row of pockets with slips standing in them. */
function ShelfSkeleton() {
  return (
    <div
      aria-busy="true"
      className="mx-auto max-w-[1180px] px-[max(5vw,16px)] pt-[clamp(28px,5vw,56px)]"
    >
      <span className="sr-only">Opening your pockets</span>
      <div className="h-12 w-[min(100%,300px)] rounded-[4px] bg-[#3b2a14]/[.08]" />
      <div className="mt-3 mb-8 h-4 w-[min(100%,340px)] rounded-[4px] bg-[#3b2a14]/[.08]" />
      <ul className="pockets" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <li key={i} className="pocket">
            <div className="pocket-slip">
              <div className="h-[170px] rounded-[2px] bg-[#fffdf7]/70" />
            </div>
            <div className="pocket-front" />
          </li>
        ))}
      </ul>
    </div>
  );
}
