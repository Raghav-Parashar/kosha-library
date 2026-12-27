import { isStaff, memberLedger, memberRegister } from "@kosha/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { RegisterView } from "@/components/members/RegisterView";
import { HEADER_H } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { StaffHeader } from "@/components/rooms/StaffHeader";
import { visitedLibraryCard } from "@/server/library";
import { currentMember, wayIn } from "@/server/session";

export const metadata: Metadata = { title: "Members" };

/** Members (सदस्य): the register — a rotary card file beside each member's ledger. Staff only. */
export default function MembersPage() {
  return (
    <Room
      id="members"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <StaffHeader current="members" />
      <main className="relative">
        <Suspense fallback={<div aria-busy="true" className="min-h-[60vh]" />}>
          <MembersContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function MembersContent() {
  const me = await currentMember();
  if (me.status === "signed-out") redirect(await wayIn());
  if (me.status === "unavailable")
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#f3ead7]">
        <h1 className="text-[40px]">The desk is closed</h1>
        <p>{me.reason}</p>
      </div>
    );
  if (!isStaff(me.actor))
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#f3ead7]">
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
  const db = me.services.db;
  const cards = await memberRegister(db, me.actor);
  const first = cards[0] ? await memberLedger(db, me.actor, cards[0].id) : null;
  const lib = await visitedLibraryCard();
  return (
    <RegisterView
      data={{
        cards,
        first,
        canRegister: lib ? !lib.isDemo : false,
        admin: me.actor.role === "admin",
      }}
    />
  );
}
