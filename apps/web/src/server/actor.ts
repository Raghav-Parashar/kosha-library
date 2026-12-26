// Turning a Better Auth session into an Actor. Shared by the /api/v1 guards and Server Components
// so both apply exactly the same rules. The actor comes from the session only (spec §8). Server-only.
import type { Actor, Db } from "@kosha/core";
import { library, member } from "@kosha/db";
import { and, eq } from "drizzle-orm";
import type { Auth } from "./auth";

const libraryIds = new Map<string, string>();

/** The library's id for a slug, or null if it has not been seeded. Cached per server instance. */
export async function libraryIdFor(
  db: Db,
  slug: string,
): Promise<string | null> {
  const hit = libraryIds.get(slug);
  if (hit) return hit;
  const [lib] = await db
    .select({ id: library.id })
    .from(library)
    .where(eq(library.slug, slug));
  if (!lib) return null;
  libraryIds.set(slug, lib.id);
  return lib.id;
}

/** Forget cached library ids (after a demo reset). */
export function clearLibraryCache(): void {
  libraryIds.clear();
}

export type MemberRow = typeof member.$inferSelect;

/** The signed-in member of `libraryId`, from the session cookie in `headers`. */
export async function sessionMember(
  db: Db,
  auth: Auth,
  headers: Headers,
  libraryId: string,
): Promise<{ actor: Actor; member: MemberRow; sessionId: string } | null> {
  if (!(headers.get("cookie") ?? "").includes("kosha.")) return null;
  const s = await auth.api.getSession({ headers });
  if (!s) return null;
  const [m] = await db
    .select()
    .from(member)
    .where(and(eq(member.userId, s.user.id), eq(member.libraryId, libraryId)));
  if (!m) return null;
  return {
    sessionId: s.session.id,
    member: m,
    actor: {
      userId: s.user.id,
      memberId: m.id,
      libraryId: m.libraryId,
      role: m.role,
      ageBand: m.ageBand,
      persona: m.demoPersona ?? undefined,
    },
  };
}
