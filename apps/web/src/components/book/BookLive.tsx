"use client";

import type { QueuePosition } from "@kosha/core";
import { useState } from "react";
import { BookActions } from "./BookActions";
import { HoldQueue } from "./HoldQueue";
import type { BookData } from "./types";

/**
 * The live part of the right page: the holds queue and your actions share one piece of state,
 * your new place in line, so the bar you earn by placing a hold joins the queue at once.
 */
export function BookLive({
  data,
  isDemo,
  growDelay,
}: {
  data: BookData;
  isDemo: boolean;
  growDelay: number;
}) {
  const [youBar, setYouBar] = useState<QueuePosition | null>(null);
  return (
    <>
      <HoldQueue
        queue={data.queue}
        isDemo={isDemo}
        youBar={youBar}
        growDelay={growDelay}
      />
      <div className="book-actions">
        <BookActions data={data} onHeld={setYouBar} />
      </div>
    </>
  );
}
