import { isStaff } from "@kosha/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { HEADER_H } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { StaffHeader } from "@/components/rooms/StaffHeader";
import { ScanView } from "@/components/scan/ScanView";
import { loadDrafts } from "@/server/drafts";
import { currentMember, wayIn } from "@/server/session";

export const metadata: Metadata = { title: "Scan to catalogue" };

/** Scan to catalogue (स्कैन): a phone camera reads the ISBN, the draft slides up, add it. Staff only. */
export default function ScanPage() {
  return (
    <Room
      id="p-scan"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <StaffHeader current="scan" />
      <main className="relative">
        <Suspense fallback={<div aria-busy="true" className="min-h-[60vh]" />}>
          <ScanContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function ScanContent() {
  const me = await currentMember();
  if (me.status === "signed-out") redirect(await wayIn());
  if (me.status === "unavailable")
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#fbf6e6]">
        <h1 className="text-[40px]">The desk is closed</h1>
        <p>{me.reason}</p>
      </div>
    );
  if (!isStaff(me.actor))
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#fbf6e6]">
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
  const data = await loadDrafts(me.services.db, me.actor);
  return <ScanView data={data} />;
}
