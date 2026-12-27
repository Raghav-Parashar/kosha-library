// The signed-in member for Server Components. Same rules as the /api/v1 guards. Server-only.
import { headers } from "next/headers";
import { sessionMember } from "./actor";
import { visitedLibrary, visitedLibraryCard } from "./library";
import type { Services } from "./services";

export type CurrentMember =
  | ({
      status: "signed-in";
      services: Services;
      libraryId: string;
    } & NonNullable<Awaited<ReturnType<typeof sessionMember>>>)
  | { status: "signed-out" }
  | { status: "unavailable"; reason: string };

/** Where a signed-out visitor is sent: the demo's cover, or a real library's sign-in card. */
export async function wayIn(): Promise<string> {
  const lib = await visitedLibraryCard();
  return lib && !lib.isDemo ? "/sign-in" : "/";
}

export async function currentMember(): Promise<CurrentMember> {
  // Who is signed in is only known for a real request, and visitedLibrary waits for one. With partial
  // prefetching, headers() can resolve while prerendering, and Better Auth then reads the clock, which
  // Next refuses there.
  const at = await visitedLibrary();
  if (!at.ok) return { status: "unavailable", reason: at.reason };
  const { services, libraryId } = at;
  const s = await sessionMember(
    services.db,
    services.auth,
    await headers(),
    libraryId,
  );
  if (!s) return { status: "signed-out" };
  return { status: "signed-in", services, libraryId, ...s };
}
