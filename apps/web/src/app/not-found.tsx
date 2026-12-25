import type { Metadata } from "next";
import Link from "next/link";
import { NoticeCard } from "@/components/notice/NoticeCard";

export const metadata: Metadata = { title: "Not in the drawer" };

export default function NotFound() {
  return (
    <NoticeCard call="404" title="No card in the drawer for that">
      <p>The page may have moved, or the address has a slip in it.</p>
      <p className="notice-links">
        <Link href="/ask">Search the catalogue</Link>
        <Link href="/">Back to the cover</Link>
      </p>
    </NoticeCard>
  );
}
