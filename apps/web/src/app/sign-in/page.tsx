import { isStaff } from "@kosha/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Room } from "@/components/rooms/Room";
import { SignInForm } from "@/components/signin/SignInForm";
import { visitedLibraryCard } from "@/server/library";
import { getServices } from "@/server/services";
import { currentMember } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };

type SearchParams = Promise<{ setup?: string | string[] }>;

/** Sign in with a library card number and password: one card on the enquiry desk. */
export default function SignInPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Room id="search" as="main" className="notice-room">
      <Suspense
        fallback={<div aria-busy="true" className="notice-card signin" />}
      >
        <SignInContent searchParams={searchParams} />
      </Suspense>
    </Room>
  );
}

async function SignInContent({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const me = await currentMember();
  if (me.status === "signed-in")
    redirect(isStaff(me.actor) ? "/desk" : "/home");
  const lib = me.status === "unavailable" ? null : await visitedLibraryCard();
  if (!lib)
    return (
      <div className="notice-card signin">
        <p className="notice-call">KOSHA MEMBER</p>
        <h1>The desk is closed</h1>
        <p>{me.status === "unavailable" ? me.reason : "Try again shortly."}</p>
      </div>
    );
  // The demo library has no passwords: its two readers enter from the cover.
  if (lib.isDemo)
    return (
      <div className="notice-card signin">
        <p className="notice-call">KOSHA MEMBER · {lib.name}</p>
        <h1>This is the demo library</h1>
        <p>
          Nobody needs a password here. Open the cover and enter as Aisha, a
          member, or Ravi, a librarian.
        </p>
        <p className="notice-links">
          <Link href="/">Open the cover</Link>
        </p>
      </div>
    );
  const services = getServices();
  return (
    <SignInForm
      libraryName={lib.name}
      startAtSetup={sp.setup !== undefined}
      emailOn={services.ok && services.services.config.email !== undefined}
    />
  );
}
