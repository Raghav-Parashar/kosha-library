import { contactOf, privacyStatus } from "@kosha/core";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { PrivacyView } from "@/components/privacy/PrivacyView";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";
import { currentMember, wayIn } from "@/server/session";

export const metadata: Metadata = { title: "Privacy" };

/** The privacy centre (गोपनीयता): history on or off, export, delete. Your own record only. */
export default function PrivacyPage() {
  return (
    <Room
      id="privacy"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <MemberHeader current="privacy" />
      <main className="relative">
        <Suspense fallback={<div aria-busy="true" className="vault" />}>
          <PrivacyContent />
        </Suspense>
      </main>
    </Room>
  );
}

async function PrivacyContent() {
  const me = await currentMember();
  if (me.status === "signed-out") redirect(await wayIn());
  if (me.status === "unavailable")
    return (
      <div className="mx-auto max-w-[720px] px-6 py-24 text-[#e9ecea]">
        <h1 className="text-[40px]">The vault is closed</h1>
        <p>{me.reason}</p>
      </div>
    );
  const s = await privacyStatus(me.services.db, me.actor);
  const name = me.member.displayName;
  return (
    <PrivacyView
      data={{
        firstName: name.split(" ")[0] ?? name,
        ...s,
        hasPassword: !me.member.demoPersona,
        contact: await contactOf(me.services.db, me.actor),
        emailOn: me.services.config.email !== undefined,
      }}
    />
  );
}
