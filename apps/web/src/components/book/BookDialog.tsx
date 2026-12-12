"use client";

import { useRouter } from "next/navigation";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { prefersReducedMotion, wait } from "@/design/animate";
import { MOTION } from "@/design/motion";
import { coverIn, flyGhost } from "./ghost";
import { freshOpener } from "./href";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** How long the ghost waits for the book to stream in before the cover simply appears. */
const COVER_WAIT_MS = 2500;

/**
 * The Book page as a dialog over the room it was opened from (spec §2, §6). The backdrop darkens
 * and the panel rises (CSS, from MOTION.spineToCover). Focus moves to Close and stays inside;
 * Esc, Close and a click on the backdrop go back. On close, focus returns to the spine that opened
 * it. When a spine opened it, a cloth ghost flies from the spine to the cover once the panel has
 * settled and the cover has streamed in; the real cover stays hidden until it lands.
 */
export function BookDialog({
  titleId,
  children,
}: {
  titleId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const panel = useRef<HTMLDivElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const [ghost, setGhost] = useState<"pending" | "done">(() =>
    typeof window !== "undefined" && freshOpener() && !prefersReducedMotion()
      ? "pending"
      : "done",
  );

  // Next keeps a closed dialog hidden in an <Activity>; reopening it reruns effects, not state.
  // Arm the ghost again whenever it is shown straight after a click on a spine.
  useLayoutEffect(() => {
    if (freshOpener() && !prefersReducedMotion()) setGhost("pending");
  }, []);

  // Focus in, scroll lock; on close, focus back to whatever opened the dialog.
  useEffect(() => {
    const opener =
      freshOpener()?.el ??
      (document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null);
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    closer.current?.focus({ preventScroll: true });
    return () => {
      root.style.overflow = overflow;
      const back =
        opener?.isConnected === true
          ? opener
          : document.querySelector<HTMLElement>("main");
      if (back && !back.hasAttribute("tabindex") && back.tagName === "MAIN")
        back.setAttribute("tabindex", "-1");
      back?.focus({ preventScroll: true });
    };
  }, []);

  // Spine to cover: wait for the panel to settle and the cover to arrive, then fly.
  useEffect(() => {
    if (ghost !== "pending") return;
    let live = true;
    (async () => {
      const from = freshOpener()?.rect;
      await wait(MOTION.spineToCover.panel.transformMs);
      const cover =
        live && from && panel.current
          ? await coverIn(panel.current, COVER_WAIT_MS)
          : null;
      if (live && from && cover) await flyGhost(from, cover);
      if (live) setGhost("done");
    })();
    return () => {
      live = false;
    };
  }, [ghost]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      router.back();
      return;
    }
    if (e.key !== "Tab" || !panel.current) return;
    const items = [
      ...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE),
    ].filter((el) => el.getClientRects().length > 0);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a backdrop click closes, as Esc and Close do; the keyboard path is Esc.
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc is handled on the dialog itself.
    <div
      className="book-dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) router.back();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="book-dialog"
        data-ghost={ghost}
        onKeyDown={onKeyDown}
      >
        <button
          ref={closer}
          type="button"
          className="book-dialog-close"
          onClick={() => router.back()}
        >
          Close · Esc
        </button>
        {children}
      </div>
    </div>
  );
}
