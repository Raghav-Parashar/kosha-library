import Link from "next/link";
import { Suspense } from "react";
import { visitedLibraryCard } from "@/server/library";
import { currentMember } from "@/server/session";
import { SignOutButton } from "./SignOutButton";

/**
 * Sign out; or, for a visitor to a library with real sign-in, Sign in. The demo library alone has
 * nothing to look up, so its button is plain markup in the prerendered page.
 */
export function AccountControl() {
  const slug = process.env.KOSHA_LIBRARY_SLUG || "central";
  if (!process.env.KOSHA_LIBRARY_HOSTS && slug === "central")
    return <SignOutButton />;
  return (
    <Suspense fallback={<SignOutButton />}>
      <Visitor />
    </Suspense>
  );
}

async function Visitor() {
  const me = await currentMember();
  if (me.status !== "signed-out" || (await visitedLibraryCard())?.isDemo)
    return <SignOutButton />;
  return (
    <Link
      href="/sign-in"
      className="inline-flex min-h-11 items-center whitespace-nowrap rounded-control border border-ink/20 px-2.5 font-medium text-[14px] text-ink no-underline sm:min-h-9 sm:px-3"
    >
      Sign in
    </Link>
  );
}
