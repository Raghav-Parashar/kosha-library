"use client";

import { useSyncExternalStore } from "react";

/** The width of the phone rooms (DESIGN.md §4, "Phone"); the same as globals.css. */
export const PHONE = "(max-width: 640px)";

function subscribe(onChange: () => void) {
  const mq = matchMedia(PHONE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** True on a phone-width screen; false on the server and while hydrating. */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => matchMedia(PHONE).matches,
    () => false,
  );
}
