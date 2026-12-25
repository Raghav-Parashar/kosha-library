// The signed-in member for Server Components. Same rules as the /api/v1 guards. Server-only.
import { io } from "next/cache";
import { headers } from "next/headers";
import { libraryIdFor, sessionMember } from "./actor";
import { getServices, type Services } from "./services";

export type CurrentMember =
  | ({
      status: "signed-in";
      services: Services;
      libraryId: string;
    } & NonNullable<Awaited<ReturnType<typeof sessionMember>>>)
  | { status: "signed-out" }
  | { status: "unavailable"; reason: string };

export async function currentMember(): Promise<CurrentMember> {
  // Who is signed in is only known for a real request. With partial prefetching, headers() can resolve
  // while prerendering, and Better Auth then reads the clock, which Next refuses there.
  await io();
  const r = getServices();
  if (!r.ok) return { status: "unavailable", reason: r.reason };
  const { db, auth, config } = r.services;
  const libraryId = await libraryIdFor(db, config.librarySlug);
  if (!libraryId)
    return {
      status: "unavailable",
      reason: "The library has not been set up. Run pnpm db:seed.",
    };
  const s = await sessionMember(db, auth, await headers(), libraryId);
  if (!s) return { status: "signed-out" };
  return { status: "signed-in", services: r.services, libraryId, ...s };
}
