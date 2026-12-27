import { isStaff } from "@kosha/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { CirculationView } from "@/components/circulation/CirculationView";
import { HEADER_H } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { StaffHeader } from "@/components/rooms/StaffHeader";
import { loadCirculation } from "@/server/circulation";
import { currentMember, wayIn } from "@/server/session";

export const metadata: Metadata = { title: "Circulation desk" };

/** The circulation desk (लेन-देन): member card, then copy; the slip is stamped on the spot. Staff only. */
export default function CirculationPage() {
  return (
    <Room
      id="circulation"
      phone="p-desk"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <StaffHeader current="circulation" />
      <main className="relative">
        <Suspense fallback={<div aria-busy="true" className="circ" />}>
          <CirculationContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function CirculationContent() {
  const me = await currentMember();
  if (me.status === "signed-out") redirect(await wayIn());
  if (me.status === "unavailable")
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#f3ebdd]">
        <h1 className="text-[40px]">The desk is closed</h1>
        <p>{me.reason}</p>
      </div>
    );
  if (!isStaff(me.actor))
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#f3ebdd]">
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
  const data = await loadCirculation(me.services.db, me.actor);
  return <CirculationView data={data} />;
}
