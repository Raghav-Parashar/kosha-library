import Link from "next/link";
import type { CSSProperties } from "react";
import { HEADER_H, MemberHeader } from "@/components/rooms/MemberHeader";
import { Room } from "@/components/rooms/Room";

/** A book id the library doesn't hold: say so plainly, in the book room, and point to the desk. */
export default function BookNotFound() {
  return (
    <Room
      id="book"
      className="relative min-h-svh bg-room-bg"
      style={{ "--header-h": `${HEADER_H}px` } as CSSProperties}
    >
      <MemberHeader current="book" />
      <main className="mx-auto max-w-[720px] px-6 py-24">
        <h1 className="text-[40px] text-room-text">
          This library doesn't hold that book.
        </h1>
        <p className="text-room-text-2">
          <Link
            href="/ask"
            className="text-teal-2 underline underline-offset-4"
          >
            Ask at the enquiry desk
          </Link>{" "}
          for something like it.
        </p>
      </main>
    </Room>
  );
}
