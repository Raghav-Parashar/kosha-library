"use client";

import { useEffect } from "react";

/** Brings the current room's link into view inside a sideways-scrolling nav (phones). */
export function ScrollCurrentIntoView({ selector }: { selector: string }) {
  useEffect(() => {
    document
      .querySelector<HTMLElement>(`${selector} [aria-current="page"]`)
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [selector]);
  return null;
}
