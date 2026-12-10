"use client";

import { useEffect, useRef, useState } from "react";
import {
  finished,
  playStamp,
  prefersReducedMotion,
  wait,
} from "@/design/animate";
import { MOTION } from "@/design/motion";

export interface ProposedActionProps {
  /** Show the slip; it arrives with MOTION.holdSlip.arrive when this turns true. */
  open: boolean;
  /** Small caps line, e.g. "PROPOSED ACTION · HOLD SLIP". */
  kind?: string;
  title: string;
  fields: [label: string, value: string][];
  confirmLabel?: string;
  dismissLabel?: string;
  /** Stamped on confirm, e.g. "HOLD PLACED · 09 DEC". */
  stampText: string;
  /** Announced to screen readers when done, e.g. "Hold placed on Klara and the Sun". */
  doneMessage: string;
  /**
   * Runs the action through the API with the signed-in person's session. The
   * model never calls this: only the button does (spec §7, proposals).
   */
  onConfirm: () => Promise<void>;
  /** After the stamped slip has gone into the pocket. */
  onFiled?: () => void;
  onDismiss?: () => void;
}

type Phase = "idle" | "working" | "stamped" | "error";

/**
 * The hold slip (DESIGN.md §6 ProposedAction): every AI suggestion arrives as a
 * slip that a person stamps. Confirm stamps it, then it slides into the card
 * pocket; Not now folds it away.
 */
export function ProposedAction({
  open,
  kind = "PROPOSED ACTION · HOLD SLIP",
  title,
  fields,
  confirmLabel = "Confirm hold",
  dismissLabel = "Not now",
  stampText,
  doneMessage,
  onConfirm,
  onFiled,
  onDismiss,
}: ProposedActionProps) {
  const slip = useRef<HTMLDivElement>(null);
  const stamp = useRef<HTMLSpanElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [shown, setShown] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [errorText, setErrorText] = useState("");

  useEffect(() => {
    if (!open) {
      setShown(false);
      return;
    }
    setPhase("idle");
    setAnnounce("");
    // Next frame, so the transition runs from the hidden state.
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, [open]);

  async function confirm() {
    if (phase === "working" || phase === "stamped") return;
    setPhase("working");
    try {
      await onConfirm();
    } catch (e) {
      setErrorText(
        e instanceof Error && e.message
          ? e.message
          : "That didn't go through. Try again.",
      );
      setPhase("error");
      return;
    }
    setPhase("stamped");
    setAnnounce(doneMessage);
    await finished(playStamp(stamp.current));
    const P = MOTION.holdSlip.toPocket;
    await wait(P.delay - MOTION.stamp.duration);
    const el = slip.current;
    if (el && !prefersReducedMotion()) {
      await finished(
        el.animate(
          [
            { transform: "none", opacity: 1 },
            { transform: `translateY(${P.y}px) scale(${P.scale})`, opacity: 0 },
          ],
          { duration: P.duration, easing: P.ease, fill: "forwards" },
        ),
      );
    }
    setShown(false);
    for (const a of el?.getAnimations() ?? []) a.cancel();
    onFiled?.();
  }

  async function dismiss() {
    const el = slip.current;
    if (el && !prefersReducedMotion()) {
      const D = MOTION.holdSlip.dismiss;
      await finished(
        el.animate(
          [
            { transform: "none", opacity: 1 },
            { transform: "scaleY(0)", opacity: 0 },
          ],
          { duration: D.duration, easing: D.ease, fill: "forwards" },
        ),
      );
    }
    setShown(false);
    for (const a of el?.getAnimations() ?? []) a.cancel();
    onDismiss?.();
  }

  return (
    <>
      {open && (
        <div ref={slip} className="hold-slip" data-shown={shown || undefined}>
          <span
            ref={stamp}
            className="stamp hold-slip-stamp"
            data-on={phase === "stamped" || undefined}
            aria-hidden="true"
          >
            {stampText}
          </span>
          <div className="font-mono font-semibold text-[12px] text-[#5c554b] tracking-[.06em]">
            {kind}
          </div>
          <div className="mt-1 mb-2.5 font-display text-[22px] text-[#1c1a17]">
            {title}
          </div>
          <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-0.5 font-mono text-[13px]">
            {fields.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-[#5c554b]">{label}</dt>
                <dd className="m-0 text-[#1c1a17]">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              className="min-h-11 rounded-control border border-teal bg-teal px-[18px] font-semibold text-[15px] text-[#f3ebdd]"
              onClick={confirm}
              aria-disabled={phase === "working" || phase === "stamped"}
            >
              {phase === "working" ? "Stamping…" : confirmLabel}
            </button>
            <button
              type="button"
              className="min-h-11 rounded-control border border-[#1c1a17]/25 bg-[#fbf7ee] px-[18px] font-semibold text-[15px] text-[#1c1a17]"
              onClick={dismiss}
              disabled={phase === "stamped"}
            >
              {dismissLabel}
            </button>
          </div>
          {phase === "error" && (
            <p role="alert" className="mt-2 mb-0 text-[14px] text-madder">
              {errorText}
            </p>
          )}
        </div>
      )}
      <output className="sr-only">{announce}</output>
    </>
  );
}
