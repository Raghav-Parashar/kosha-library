import type { CSSProperties } from "react";
import { KoshaLockup } from "@/components/brand/KoshaMark";
import { BookOpening } from "@/components/landing/BookOpening";
import { Room } from "@/components/rooms/Room";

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
          <KoshaLockup markSize={34} sub="Central Library" />
        </div>
      </header>
      <main>
        <BookOpening />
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
