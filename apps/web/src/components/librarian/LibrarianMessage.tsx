"use client";

import { type ReactNode, useEffect, useState } from "react";
import { prefersReducedMotion } from "@/design/animate";

/**
 * Reveal `text` word by word (MOTION.enquiry.voice pacing) for demo and replay
 * surfaces. Live answers stream at the model's pace instead: pass the growing
 * text straight to LibrarianMessage.
 */
export function useWordReveal(
  text: string,
  msPerWord: number,
  startDelay = 0,
  runKey: unknown = 0,
) {
  const [shown, setShown] = useState("");
  const [done, setDone] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runKey restarts the reveal
  useEffect(() => {
    const words = text.split(" ");
    if (prefersReducedMotion() || !text) {
      setShown(text);
      setDone(true);
      return;
    }
    setShown("");
    setDone(false);
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      i += 1;
      setShown(words.slice(0, i).join(" "));
      if (i < words.length) timer = setTimeout(step, msPerWord);
      else setDone(true);
    };
    timer = setTimeout(step, startDelay);
    return () => clearTimeout(timer);
  }, [text, msPerWord, startDelay, runKey]);
  return { shown, done };
}

export interface LibrarianMessageProps {
  /** The main answer, in the librarian's Caslon voice. May grow while streaming. */
  answer: ReactNode;
  /** A quieter second sentence in the interface face. */
  aside?: string;
  /** Provenance line, e.g. "Sources: library catalogue only · 3 tool calls". */
  sources?: string;
  /** True while text is still arriving: the live region stays busy until done. */
  streaming?: boolean;
  /** Proposed actions (hold slips) and the pocket count go here. */
  children?: ReactNode;
}

/**
 * The librarian's answer (DESIGN.md §6 LibrarianMessage): always marked as AI,
 * streamed into a polite live region that announces the complete answer once.
 */
export function LibrarianMessage({
  answer,
  aside,
  sources,
  streaming,
  children,
}: LibrarianMessageProps) {
  return (
    <section className="librarian" aria-label="Kosha librarian">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 font-semibold text-[14px] text-teal-2">
        <span>Kosha librarian</span>
        <span className="ai-mark">AI · answers from the catalogue only</span>
      </div>
      <div aria-live="polite" aria-busy={streaming || undefined}>
        <div className="m-0 min-h-[3lh] font-voice text-[clamp(21px,2.2vw,26px)] text-ink italic leading-[1.4]">
          {answer}
        </div>
        {aside !== undefined && (
          <p className="mt-3 mb-0 min-h-[2lh] text-[16px] text-ink-2">
            {aside}
          </p>
        )}
      </div>
      {children}
      {sources && !streaming && (
        <p className="mt-3.5 mb-0 font-mono text-[12px] text-ink-2">
          {sources}
        </p>
      )}
    </section>
  );
}
