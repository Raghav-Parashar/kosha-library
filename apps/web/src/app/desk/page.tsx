import { isStaff } from "@kosha/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { DeskView } from "@/components/desk/DeskView";
import { HEADER_H } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { StaffHeader } from "@/components/rooms/StaffHeader";
import { loadDesk } from "@/server/desk";
import { currentMember, wayIn } from "@/server/session";

export const metadata: Metadata = { title: "Command centre" };

/** The Command centre (नियंत्रण): the circulation office at a glance. Staff only. */
export default function DeskPage() {
  return (
    <Room
      id="command"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <StaffHeader current="desk" />
      <main className="relative">
        <Suspense fallback={<DeskSkeleton />}>
          <DeskContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function DeskContent() {
  const me = await currentMember();
  if (me.status === "signed-out") redirect(await wayIn());
  if (me.status === "unavailable")
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#f1e6d0]">
        <h1 className="text-[40px]">The desk is closed</h1>
        <p>{me.reason}</p>
      </div>
    );
  if (!isStaff(me.actor))
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#f1e6d0]">
        <h1 className="text-[40px]">This room is for library staff</h1>
        <p>
          <Link
            href="/home"
            className="text-marigold underline underline-offset-4"
          >
            Back to your reading room
          </Link>
        </p>
      </div>
    );
  const data = await loadDesk(me.services.db, me.actor, me.member.displayName);
  return <DeskView data={data} />;
}

function DeskSkeleton() {
  const block = "rounded-[10px] bg-[#f1e6d0]/[.08]";
  return (
    <div
      aria-busy="true"
      className="mx-auto max-w-[1180px] px-[max(4vw,16px)] pt-[clamp(24px,4vw,44px)]"
    >
      <span className="sr-only">Opening the desk</span>
      <div className={`${block} h-10 w-[min(100%,420px)]`} />
      <div className="desk-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${block} h-[118px]`} />
        ))}
      </div>
      <div className="desk-panels">
        <div className={`${block} h-[320px]`} />
        <div className={`${block} h-[320px]`} />
      </div>
    </div>
  );
}
