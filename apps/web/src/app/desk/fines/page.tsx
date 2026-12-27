import { isStaff } from "@kosha/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { FinesView } from "@/components/fines/FinesView";
import { HEADER_H } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { StaffHeader } from "@/components/rooms/StaffHeader";
import { loadFines } from "@/server/fines";
import { currentMember, wayIn } from "@/server/session";

export const metadata: Metadata = { title: "Fines" };

/** Fines (जुर्माना): the receipt book; each fine shows its rule; collect or waive with a reason. Staff only. */
export default function FinesPage() {
  return (
    <Room
      id="fines"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <StaffHeader current="fines" />
      <main className="relative">
        <Suspense fallback={<div aria-busy="true" className="min-h-[60vh]" />}>
          <FinesContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function FinesContent() {
  const me = await currentMember();
  if (me.status === "signed-out") redirect(await wayIn());
  if (me.status === "unavailable")
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#f7e9ec]">
        <h1 className="text-[40px]">The desk is closed</h1>
        <p>{me.reason}</p>
      </div>
    );
  if (!isStaff(me.actor))
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#f7e9ec]">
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
  const data = await loadFines(me.services.db, me.actor);
  return <FinesView data={data} />;
}
