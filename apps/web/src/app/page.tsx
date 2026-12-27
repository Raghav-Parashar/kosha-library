import { type CSSProperties, Suspense } from "react";
import { KoshaLockup } from "@/components/brand/KoshaMark";
import { BookOpening } from "@/components/landing/BookOpening";
import { LibraryName } from "@/components/rooms/LibraryName";
import { Room } from "@/components/rooms/Room";
import { MOTION } from "@/design/motion";
import { visitedLibraryCard } from "@/server/library";

const HEADER_H = 57;

export default function LandingPage() {
  return (
    <Room
      id="landing"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <header
        className="sticky top-0 z-50 border-line border-b bg-vellum/90 backdrop-blur-md"
        style={{ height: HEADER_H }}
      >
        <div className="mx-auto flex h-full max-w-[1320px] items-center gap-4 px-[max(5vw,16px)]">
          <KoshaLockup markSize={34} sub={<LibraryName />} />
        </div>
      </header>
      <main>
        <Cover />
      </main>
      <footer className="mx-auto flex max-w-[1320px] flex-wrap justify-between gap-3 border-line border-t px-[max(5vw,16px)] pt-6 pb-12 font-mono text-[13px]">
        <span>
          Kosha · <span lang="hi">कोश</span> · a library you can feel
        </span>
        <a href="/lab" className="text-teal-2">
          Design lab
        </a>
      </footer>
    </Room>
  );
}

/**
 * The demo library alone is the whole prerendered page, as it always was. A deployment with a
 * library of its own, or several, asks which one this address is, and holds the book's place meanwhile.
 */
function Cover() {
  const slug = process.env.KOSHA_LIBRARY_SLUG || "central";
  if (!process.env.KOSHA_LIBRARY_HOSTS && slug === "central")
    return <BookOpening />;
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          style={{ height: `${MOTION.coverOpen.sectionVh}vh` }}
        />
      }
    >
      <VisitedCover />
    </Suspense>
  );
}

async function VisitedCover() {
  const lib = await visitedLibraryCard();
  return lib && !lib.isDemo ? (
    <BookOpening library={{ name: lib.name }} />
  ) : (
    <BookOpening />
  );
}
