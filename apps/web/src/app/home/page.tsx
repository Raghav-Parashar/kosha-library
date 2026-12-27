import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { HomeView } from "@/components/home/HomeView";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { loadHome } from "@/server/home";
import { currentMember, wayIn } from "@/server/session";

export const metadata: Metadata = { title: "Home" };

/** Home (आज): the reading room. The shell prerenders; the member's shelf streams in. */
export default function HomePage() {
  return (
    <Room
      id="home"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <MemberHeader current="home" />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="skylight" />
      </div>
      <main className="relative">
        <Suspense fallback={<HomeSkeleton />}>
          <HomeContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function HomeContent() {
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
  const data = await loadHome(me.services.db, me.actor, me.member.displayName);
  return <HomeView data={data} />;
}

/** Skeleton shaped like the room: a greeting, a hold card, two slips and a row of spines. */
function HomeSkeleton() {
  const block = "rounded-[4px] bg-[#1c1a17]/[.06]";
  return (
    <div
      aria-busy="true"
      className="mx-auto max-w-[1180px] px-[max(5vw,16px)] pt-[clamp(28px,5vw,56px)]"
    >
      <span className="sr-only">Opening your shelf</span>
      <div className={`${block} h-12 w-[min(100%,460px)]`} />
      <div className={`${block} mt-3 mb-8 h-4 w-[min(100%,380px)]`} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className={`${block} h-[158px] rounded-[12px]`} />
        <div className="grid grid-cols-2 gap-3">
          <div className={`${block} h-[110px]`} />
          <div className={`${block} h-[110px]`} />
        </div>
      </div>
      <div className="mt-14 flex items-end gap-1.5">
        {[210, 240, 225, 255, 215, 245, 230].map((h) => (
          <div
            key={h}
            className={`${block} w-10 rounded-[3px_3px_1px_1px]`}
            style={{ height: h }}
          />
        ))}
      </div>
    </div>
  );
}
