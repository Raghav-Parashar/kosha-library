import { isStaff, policyBoard } from "@kosha/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { PolicyBoardView } from "@/components/policies/PolicyBoardView";
import { HEADER_H } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { StaffHeader } from "@/components/rooms/StaffHeader";
import { currentMember, wayIn } from "@/server/session";

export const metadata: Metadata = { title: "Policies and calendar" };

/** Policies and calendar (नियम): the rules pinned up, and closed days on a wall calendar. Staff only. */
export default function PoliciesPage() {
  return (
    <Room
      id="policies"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <StaffHeader current="policies" />
      <main className="relative">
        <Suspense fallback={<div aria-busy="true" className="min-h-[60vh]" />}>
          <PoliciesContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function PoliciesContent() {
  const me = await currentMember();
  if (me.status === "signed-out") redirect(await wayIn());
  if (me.status === "unavailable")
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#1c1a17]">
        <h1 className="text-[40px]">The desk is closed</h1>
        <p>{me.reason}</p>
      </div>
    );
  if (!isStaff(me.actor))
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#1c1a17]">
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
  const data = await policyBoard(me.services.db, me.actor);
  return <PolicyBoardView data={data} />;
}
