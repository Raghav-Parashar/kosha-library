"use client";

import { NoticeCard } from "@/components/notice/NoticeCard";

/** A room that failed to load. The message never shows internals; the digest finds it in the logs. */
export default function RoomError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const digest =
    error instanceof Error && "digest" in error ? String(error.digest) : null;
  return (
    <NoticeCard call="500" title="This room didn’t open">
      <p>
        Something went wrong on our side. Nothing you borrowed or reserved has
        changed.
      </p>
      <p className="notice-links">
        <button type="button" onClick={() => retry()}>
          Try again
        </button>
        {/* A full load, not a client navigation: it also clears whatever broke. */}
        <a href="/">Back to the cover</a>
      </p>
      {digest && <p className="notice-ref">Reference {digest}</p>}
    </NoticeCard>
  );
}
