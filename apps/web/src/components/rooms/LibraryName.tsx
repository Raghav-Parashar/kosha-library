import { Suspense } from "react";
import { visitedLibraryCard } from "@/server/library";

/**
 * The library's name under the mark. For the demo library alone it is plain text in the prerendered
 * page; a deployment with a library of its own, or several, looks it up.
 */
export function LibraryName() {
  const slug = process.env.KOSHA_LIBRARY_SLUG || "central";
  if (!process.env.KOSHA_LIBRARY_HOSTS && slug === "central")
    return "Central Library";
  return (
    <Suspense fallback="Library">
      <Visited />
    </Suspense>
  );
}

async function Visited() {
  return (await visitedLibraryCard())?.name ?? "Library";
}
