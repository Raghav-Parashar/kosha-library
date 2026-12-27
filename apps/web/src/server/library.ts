// Which library a request is for: the address it came to decides (KOSHA_LIBRARY_HOSTS), and every
// other address gets the default. That choice gives no rights: a session counts only in a library its
// user is a member of. Server-only.
import { library } from "@kosha/db";
import { eq } from "drizzle-orm";
import { io } from "next/cache";
import { headers } from "next/headers";
import { libraryIdFor } from "./actor";
import { slugForHost } from "./library-hosts";
import { getServices, type Services } from "./services";

export type VisitedLibrary =
  | { ok: true; services: Services; libraryId: string }
  | { ok: false; reason: string };

/** For Server Components. Waits for a real request, so nothing is frozen into a prerendered page. */
export async function visitedLibrary(): Promise<VisitedLibrary> {
  await io();
  const r = getServices();
  if (!r.ok) return r;
  const { db, config } = r.services;
  const host = (await headers()).get("host");
  const libraryId = await libraryIdFor(
    db,
    slugForHost(config.libraryHosts, host) ?? config.librarySlug,
  );
  return libraryId
    ? { ok: true, services: r.services, libraryId }
    : {
        ok: false,
        reason: "The library has not been set up. Run pnpm db:seed.",
      };
}

const cards = new Map<string, { name: string; isDemo: boolean }>();

/** What the library is called, and whether it is the demo. Remembered per server instance. */
export async function visitedLibraryCard() {
  const at = await visitedLibrary();
  if (!at.ok) return null;
  const known = cards.get(at.libraryId);
  if (known) return known;
  const [lib] = await at.services.db
    .select({ name: library.name, isDemo: library.isDemo })
    .from(library)
    .where(eq(library.id, at.libraryId));
  if (lib) cards.set(at.libraryId, lib);
  return lib ?? null;
}
