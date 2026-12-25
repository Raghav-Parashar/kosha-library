import type { ReactNode } from "react";
import { Room } from "@/components/rooms/Room";

/** A single catalogue card on the oak desk: for pages that can't show what was asked for. */
export function NoticeCard({
  call,
  title,
  children,
}: {
  call: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <Room id="search" as="main" className="notice-room">
      <div className="notice-card">
        <p className="notice-call">{call}</p>
        <h1>{title}</h1>
        {children}
      </div>
    </Room>
  );
}
